"""Accountherstel: `app.cli reset-account` en het tijdelijke wachtwoord bij de eerste login."""

from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select, update

from app import cli
from app.core.db import get_sessionmaker
from app.core.errors import VaultXError
from app.models import AuditLog, User
from tests.soft_webauthn import SoftKey
from tests.test_bitwarden_parity import _enable_2fa
from tests.test_password_login import create, pw_login
from tests.test_vault import enroll, token
from tests.test_webauthn import add_login_key


async def change(c, ticket, new):
    return await c.post_json("/auth/password/change-temporary", {"ticket": ticket, "new_password": new})


async def test_reset_account_full_flow(admin, make_client):
    u = await create(admin)
    c = await make_client()
    assert (await pw_login(c, "carol")).status_code == 200
    await add_login_key(c, SoftKey())

    res = await cli.reset_account("carol@example.com")
    assert re.fullmatch(r"([A-Za-z2-9]{5}-){3}[A-Za-z2-9]{5}", res.password)
    assert res.login_keys == 1 and res.sessions_revoked >= 1
    assert timedelta(minutes=55) < res.valid_until - datetime.now(UTC) <= timedelta(minutes=60)
    # Bestaande sessie ligt eruit; het oude wachtwoord werkt niet meer
    assert (await c.get("/api/v1/me")).status_code == 401
    assert (await pw_login(c, "carol")).status_code == 401

    # Tijdelijk wachtwoord: geen sessie, wel een ticket om een eigen wachtwoord te kiezen
    c2 = await make_client()
    r = await pw_login(c2, "carol", res.password)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["password_change"] == "required" and "redirect_url" not in body
    assert "second_step" not in body  # de sleutel is weg
    assert (await c2.get("/api/v1/me")).status_code == 401

    # Vervalst ticket, leeg of hetzelfde wachtwoord: geweigerd
    assert (await change(c2, body["ticket"] + "x", "nieuw-eigen-wachtwoord")).status_code == 401
    assert (await change(c2, body["ticket"], res.password)).status_code == 422
    r = await c2.post("/auth/password/change-temporary", json={"ticket": body["ticket"], "new_password": "x"})
    assert r.status_code == 403  # CSRF-header

    r = await change(c2, body["ticket"], "nieuw-eigen-wachtwoord")
    assert r.status_code == 200, r.text
    assert r.json()["redirect_url"] == f"/users/{u['id']}?hersteld=1"
    me = (await c2.get("/api/v1/me")).json()
    assert me["username"] == "carol"
    assert (await c2.get("/api/v1/me/security-keys")).json()["keys"] == []
    # Ticket is maar één keer bruikbaar (wachtwoord is gewijzigd)
    assert (await change(c2, body["ticket"], "nog-een-ander")).status_code == 401
    # Tijdelijk wachtwoord werkt niet meer, het nieuwe wel en meteen
    c3 = await make_client()
    assert (await pw_login(c3, "carol", res.password)).status_code == 401
    assert "redirect_url" in (await pw_login(c3, "carol", "nieuw-eigen-wachtwoord")).json()

    async with get_sessionmaker()() as db:
        actions = (await db.scalars(select(AuditLog.action).where(AuditLog.target_id == u["id"]))).all()
    assert "user.account_reset" in actions and "user.password_change" in actions


async def test_temporary_password_expires(admin, make_client):
    await create(admin)
    res = await cli.reset_account("carol")
    c = await make_client()
    ticket = (await pw_login(c, "carol", res.password)).json()["ticket"]
    async with get_sessionmaker()() as db:
        await db.execute(
            update(User)
            .where(User.username == "carol")
            .values(password_temporary_until=datetime.now(UTC) - timedelta(seconds=1))
        )
        await db.commit()
    r = await pw_login(c, "carol", res.password)
    assert r.status_code == 401 and "verlopen" in r.text
    assert (await change(c, ticket, "nieuw-eigen-wachtwoord")).status_code == 401
    # Een nieuwe reset geeft een nieuw, werkend tijdelijk wachtwoord
    res2 = await cli.reset_account("carol", minutes=10)
    assert (await pw_login(c, "carol", res2.password)).json()["password_change"] == "required"


async def test_reset_account_vault_two_factor_but_not_vault_key(make_client):
    c = await make_client()
    account = await enroll(c, "dora")
    await _enable_2fa(c, account)
    assert (await token(c, account.email, account.password_hash)).status_code == 400

    # Met --keep-vault-2fa blijft de tweestapsverificatie van de kluis staan
    res = await cli.reset_account("dora", keep_vault_2fa=True)
    assert res.vault_two_factor is False
    assert (await token(c, account.email, account.password_hash)).status_code == 400

    # Standaard gaat ze uit; het master password blijft hetzelfde (kluis niet geraakt)
    res = await cli.reset_account("dora@example.com", password="mijn-tijdelijke")
    assert res.vault_two_factor is True and res.password == "mijn-tijdelijke"
    r = await token(c, account.email, account.password_hash)
    assert r.status_code == 200, r.text
    # Authentik-account kreeg een (tijdelijk) VaultX-wachtwoord; Authentik-sessie ingetrokken
    assert (await c.get("/api/v1/me")).status_code == 401
    assert (await pw_login(c, "dora", "mijn-tijdelijke")).json()["password_change"] == "required"


async def test_reset_account_revokes_api_keys_and_devices(make_client):
    """Accountherstel trekt ook de API-sleutels in en koppelt de toestellen (kluisontgrendeling) los,
    zodat wie het account misbruikte er daarna niet via een sleutel of een al-ontgrendeld toestel bij kan."""
    from app.models import ApiKey, VaultDeviceUnlock
    from tests.test_device_unlock import register as du_register
    from tests.test_device_unlock import setup as du_setup

    c, account = await du_setup(make_client, sub="jordan")
    r, _ = await du_register(c, account)
    assert r.status_code == 201, r.text
    token = (await c.post_json("/api/v1/me/api-keys", {"name": "dashboard"})).json()["token"]

    # De sleutel werkt en het toestel staat in de lijst.
    bot = await make_client()
    auth = {"Authorization": f"Bearer {token}"}
    assert (await bot.get("/api/v1/stats", headers=auth)).status_code == 200
    assert len((await c.get("/api/v1/vault/device-unlock")).json()["devices"]) == 1

    res = await cli.reset_account("jordan@example.com")
    assert res.api_keys_revoked == 1 and res.devices_unlinked == 1

    # De sleutel doet niets meer en het toestel is losgekoppeld.
    assert (await bot.get("/api/v1/stats", headers=auth)).status_code == 401
    async with get_sessionmaker()() as db:
        key = (await db.scalars(select(ApiKey).where(ApiKey.user_id == res.user.id))).one()
        assert key.revoked_at is not None
        dev = (
            await db.scalars(select(VaultDeviceUnlock).where(VaultDeviceUnlock.user_id == res.user.id))
        ).one()
        assert dev.revoked_at is not None and dev.revoked_reason == "account_reset"

    # In de audit staat hoeveel er is ingetrokken.
    async with get_sessionmaker()() as db:
        details = (
            await db.scalars(
                select(AuditLog.details).where(
                    AuditLog.action == "user.account_reset", AuditLog.target_id == str(res.user.id)
                )
            )
        ).one()
    assert details["api_keys_revoked"] == 1 and details["devices_unlinked"] == 1


async def test_reset_account_errors(admin):
    await create(admin)
    with pytest.raises(VaultXError):
        await cli.reset_account("niemand@example.com")
    with pytest.raises(VaultXError):
        await cli.reset_account("carol", minutes=1)


async def test_admin_password_reset_clears_temporary(admin, make_client):
    u = await create(admin)
    await cli.reset_account("carol")
    r = await admin.put(
        f"/api/v1/users/{u['id']}/password",
        json={"password": "door-beheerder-gezet"},
        headers=admin.mutating_headers(),
    )
    assert r.status_code in (200, 204), r.text
    c = await make_client()
    assert "redirect_url" in (await pw_login(c, "carol", "door-beheerder-gezet")).json()


def test_cli_main_prints_password(monkeypatch, capsys):
    from app.cli import AccountReset

    async def fake(login=None, **kw):
        return AccountReset(
            User(username=login, email=None),
            "abcde-fghjk-mnpqr-stuvw",
            datetime.now(UTC) + timedelta(hours=1),
            2,
            True,
            3,
            False,
        )

    monkeypatch.setattr(cli, "reset_account", fake)
    assert cli.main(["reset-account", "carol.ABCD-EFGH-JKLM-NPQR"]) == 0
    out = capsys.readouterr().out
    assert "abcde-fghjk-mnpqr-stuvw" in out and "master password" in out


# --- Herstelcode vanaf de loginpagina -----------------------------------------------------


async def request_code(c, login):
    return await c.post_json("/auth/password/reset-request", {"login": login})


async def test_reset_request_same_answer_for_any_login(admin, make_client):
    await create(admin)
    c = await make_client()
    a = await request_code(c, "Carol@Example.com ")
    b = await request_code(c, "bestaat.niet@example.com")
    assert a.status_code == b.status_code == 200
    assert set(a.json()) == set(b.json()) == {"code", "expires_at"}
    assert re.fullmatch(r"carol@example\.com\.([A-Z2-9]{4}-){3}[A-Z2-9]{4}", a.json()["code"])
    assert b.json()["code"].startswith("bestaat.niet@example.com.")
    # Zonder CSRF-header geen code
    r = await c.post("/auth/password/reset-request", json={"login": "carol"})
    assert r.status_code == 403


async def test_reset_with_code(admin, make_client):
    u = await create(admin)
    c = await make_client()
    code = (await request_code(c, "carol@example.com")).json()["code"]

    # Zelfverzonnen of aangepaste codes werken niet
    login_part, secret = code.rsplit(".", 1)
    for bad in (f"admin.{secret}", f"{login_part}.AAAA-BBBB-CCCC-DDDD", "carol", f"{login_part}.{secret}X"):
        with pytest.raises(VaultXError):
            await cli.reset_account(code=bad)

    # Spaties rond de code (plakken) en hoofdletters in de login maken niet uit
    res = await cli.reset_account(code=f"  {code.replace('carol', 'Carol')} ")
    assert res.user.id is not None and str(res.user.id) == u["id"]
    assert (await pw_login(c, "carol", res.password)).json()["password_change"] == "required"
    # Eenmalig
    with pytest.raises(VaultXError, match="Onbekende|al gebruikt"):
        await cli.reset_account(code=code)

    async with get_sessionmaker()() as db:
        details = (
            await db.scalars(
                select(AuditLog.details).where(
                    AuditLog.action == "user.account_reset", AuditLog.target_id == u["id"]
                )
            )
        ).one()
    assert details["via"] == "herstelcode" and details["request_id"]


async def test_reset_code_expires(admin, make_client):
    from app.models import AccountResetRequest

    await create(admin)
    c = await make_client()
    (await request_code(c, "carol")).json()["code"]
    new = (await request_code(c, "carol")).json()["code"]
    # Both codes stay valid (VX-12); they expire after REQUEST_HOURS.
    async with get_sessionmaker()() as db:
        await db.execute(
            update(AccountResetRequest).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
        )
        await db.commit()
    with pytest.raises(VaultXError, match="verlopen"):
        await cli.reset_account(code=new)


async def test_valid_code_for_unknown_account_changes_nothing(make_client):
    c = await make_client()
    code = (await request_code(c, "niemand@example.com")).json()["code"]
    with pytest.raises(VaultXError, match="geen eenduidig Vault-X-account"):
        await cli.reset_account(code=code)
    with pytest.raises(VaultXError, match="al gebruikt|Onbekende"):
        await cli.reset_account(code=code)


async def test_reset_requests_are_capped(monkeypatch, make_client):
    from sqlalchemy import func

    from app.models import AccountResetRequest
    from app.services import account_reset

    monkeypatch.setattr(account_reset, "MAX_OPEN_REQUESTS", 3)
    c = await make_client()
    answers = [(await request_code(c, f"spam{i}")).status_code for i in range(6)]
    # VX-12: above the cap the answer says so, instead of showing a code that never works.
    assert answers == [200, 200, 200, 429, 429, 429]
    async with get_sessionmaker()() as db:
        assert await db.scalar(select(func.count()).select_from(AccountResetRequest)) == 3


async def test_a_new_request_does_not_cancel_an_earlier_code(admin, make_client, monkeypatch):
    """VX-12: someone asking a code for your login doesn't invalidate the code you gave the admin,
    and one address or one login can't fill the table."""
    from app.services import account_reset

    await create(admin)
    mine = (await request_code(await make_client(), "carol")).json()["code"]
    other = await make_client()
    answers = [(await request_code(other, "carol")).status_code for _ in range(3)]
    assert answers == [200, 200, 429], "at most three open codes per login"
    out = await cli.reset_account(code=mine)
    assert out  # the first code still works
    # After the reset the other open codes for carol are gone.
    assert (await request_code(other, "carol")).status_code == 200

    monkeypatch.setattr(account_reset, "MAX_PER_ADDRESS", 2)
    flood = await make_client()
    answers = [(await request_code(flood, f"x{i}")).status_code for i in range(4)]
    # The test client always has the same address, so earlier requests count too.
    assert answers.count(200) <= 2 and answers[-1] == 429


def test_cli_requires_code_or_login(capsys):
    assert cli.main(["reset-account"]) == 1
    assert "herstelcode" in capsys.readouterr().err


async def test_requests_count_per_network_and_ipv6_rotation_does_not_help(admin):
    """The per-login limit counts per network (an IPv6 /64 is one), so others can't use up
    your requests from one place; a total per login caps many places."""
    from app.core.context import RequestMeta
    from app.core.db import get_sessionmaker
    from app.core.errors import TooManyAttemptsError
    from app.services import account_reset

    assert account_reset.network_of("2001:db8:1:2::5") == account_reset.network_of("2001:db8:1:2:ffff::9")
    assert account_reset.network_of("2001:db8:1:3::5") != account_reset.network_of("2001:db8:1:2::5")
    assert account_reset.network_of("::ffff:192.0.2.7") == "192.0.2.7"

    async def ask(ip: str) -> bool:
        async with get_sessionmaker()() as db:
            try:
                await account_reset.create_request(db, "dana", RequestMeta(ip_address=ip))
            except TooManyAttemptsError:
                return False
            return True

    rotating = [await ask(f"2001:db8:1:2::{i}") for i in range(1, 5)]
    assert rotating == [True, True, True, False]
    assert await ask("192.0.2.10"), "the owner, elsewhere, still gets a code"
