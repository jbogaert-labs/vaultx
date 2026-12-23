"""Authentik is een toevoeging: je VaultX-wachtwoord werkt ook van buitenaf, maar
daar altijd met een tweede stap, een limiet per IP en een ntfy-melding. LDAP blijft thuis."""

from __future__ import annotations

import json

import httpx
import pytest
from sqlalchemy import delete, update

from app.core.config import get_settings
from app.core.db import get_sessionmaker
from app.models import FailedAttempt, User
from app.services import totp
from tests.conftest import VaultXClient
from tests.test_ldap_login import _ldap, _ready
from tests.test_login_totp import _next_code
from tests.test_password_login import PW, create, pw_login

OUTSIDE = "https://vaultx.example.com"
LAN = "https://192.168.1.160"


@pytest.fixture(autouse=True)
def _public(admin, monkeypatch):
    monkeypatch.setattr(get_settings(), "public_url", OUTSIDE)


async def _with_totp(make_client) -> str:
    c = await make_client(LAN)
    assert (await pw_login(c, "carol")).status_code == 200
    started = (await c.post_json("/api/v1/me/login-totp/start", {"password": PW})).json()
    r = await c.post_json("/api/v1/me/login-totp/confirm", {"code": _next_code(started["secret"])})
    assert r.status_code == 200, r.text
    return started["secret"]


async def test_outside_password_login_needs_second_step_and_alerts(admin, make_client, ntfy_box):
    await create(admin)
    out = await make_client(OUTSIDE)
    m = (await out.get("/auth/methods")).json()
    assert m["authentik"] and m["password"] and m["mfa_outside"] and not m["ldap"]
    assert not m["auto_redirect"]  # Authentik blijft de knop, niet meteen doorsturen

    # Zonder tweede stap: geweigerd (wel in de auditlog), geen sessie.
    r = await pw_login(out, "carol")
    # Security review VX-10: the same answer as a wrong password (no password oracle from outside);
    # the login page already says that a second step is needed from outside (mfa_outside).
    assert r.status_code == 401, r.text
    assert (await out.get("/api/v1/me")).status_code == 401

    secret = await _with_totp(make_client)
    step = (await pw_login(out, "carol")).json()
    assert step["totp"]
    r = await out.post_json(
        "/auth/password/second-step", {"ticket": step["ticket"], "code": _next_code(secret, totp.PERIOD)}
    )
    assert r.status_code == 200, r.text
    assert (await out.get("/api/v1/me")).json()["username"] == "carol"
    # ntfy (plugin): wel wat er gebeurde, nooit wie, vanwaar of welke browser (staat in de auditlog).
    [msg] = ntfy_box.sent
    assert msg["title"] == "Login zonder Authentik van buitenaf" and msg["priority"] == 3
    assert "wachtwoord + code" in msg["message"]
    assert msg["click"] == f"{OUTSIDE}/audit?action=auth.login"
    raw = json.dumps(msg)
    assert "carol" not in raw and "carol@example.com" not in raw and "testclient" not in raw

    audit = (await admin.get("/api/v1/audit", params={"action": "auth.login"})).json()["items"]
    ok = [a for a in audit if a["outcome"] == "success" and a["details"].get("van_buitenaf")]
    assert ok and ok[0]["details"]["second_step"] == "authenticator-app"
    denied = [a for a in audit if a["details"].get("reason") == "van buitenaf: tweede stap verplicht"]
    assert denied


async def test_lan_session_without_second_step_not_valid_outside(admin, make_client):
    await create(admin)
    lan = await make_client(LAN)
    assert (await pw_login(lan, "carol")).status_code == 200
    name = get_settings().session_cookie_name
    token = lan.cookies.get(name)
    out = await make_client(OUTSIDE)
    r = await out.get("/api/v1/me", headers={"Cookie": f"{name}={token}"})
    assert r.status_code == 401
    # Een Authentik-sessie werkt overal.
    assert (await admin.get("/api/v1/me")).status_code == 200


async def test_ip_limit_outside(admin, make_client, monkeypatch, ntfy_box):
    await create(admin)
    await create(admin, username="dave", email="dave@example.com")
    monkeypatch.setattr(get_settings(), "external_login_max_failed_per_ip", 3)
    out = await make_client(OUTSIDE)
    # Verschillende accounts, telkens fout: de vergrendeling per account helpt niet, die per IP wel.
    for login in ("carol", "dave", "carol"):
        assert (await pw_login(out, login, password="fout-fout-fout")).status_code == 401
    r = await pw_login(out, "dave")
    assert r.status_code == 429
    assert (await pw_login(out, "carol")).status_code == 429
    # Eén ntfy-melding (ontdubbeld), zonder IP-adres of accountnamen.
    await ntfy_box.drain()
    [msg] = ntfy_box.sent
    assert msg["title"] == "Aanmeldpogingen van buitenaf geblokkeerd" and msg["priority"] == 3
    assert "carol" not in msg["message"] and "127.0.0.1" not in msg["message"]
    # Thuis telt die limiet niet.
    assert (await pw_login(await make_client(LAN), "dave")).status_code == 200


async def test_ip_limit_is_the_same_for_every_refused_attempt(admin, make_client, monkeypatch):
    """The answers of a refused login are equal, so the limit per address is too."""
    await create(admin)
    monkeypatch.setattr(get_settings(), "external_login_max_failed_per_ip", 3)

    async def next_after(*attempts: tuple[str, str]) -> int:
        async with get_sessionmaker()() as db:
            await db.execute(delete(FailedAttempt))
            await db.execute(update(User).values(failed_logins=0, locked_until=None))
            await db.commit()
        out = await make_client(OUTSIDE)
        for login, password in attempts:
            assert (await pw_login(out, login, password=password)).status_code == 401
        return (await pw_login(out, "carol", password="fout")).status_code

    assert await next_after(("carol", "fout"), ("carol", "fout"), ("carol", "fout")) == 429
    # An unknown name, and the right password of an account without a second step.
    assert await next_after(("nobody", "fout"), ("nobody", "fout"), ("nobody", "fout")) == 429
    assert await next_after(("carol", "fout"), ("carol", "fout"), ("carol", PW)) == 429
    assert await next_after(("carol", "fout"), ("carol", "fout")) == 401

    # One line in the audit log when the limit is reached, not one for every request after it.
    reason = "van buitenaf: te veel mislukte pogingen vanaf dit IP"

    async def lines() -> int:
        audit = (await admin.get("/api/v1/audit", params={"action": "auth.login"})).json()["items"]
        return len([a for a in audit if a["details"].get("reason") == reason])

    before = await lines()
    out = await make_client(OUTSIDE)
    for _ in range(4):
        assert (await pw_login(out, "carol", password="fout")).status_code == 429
    assert await lines() == before


async def test_ip_limit_counts_an_ipv6_network_as_one_address(admin, app, monkeypatch):
    await create(admin)
    monkeypatch.setattr(get_settings(), "external_login_max_failed_per_ip", 3)

    async def attempt(address: str) -> int:
        transport = httpx.ASGITransport(app=app, client=(address, 40000))
        async with VaultXClient(transport=transport, base_url=OUTSIDE) as c:
            return (await pw_login(c, "nobody", password="fout")).status_code

    assert [await attempt(f"2001:db8:1:2::{i}") for i in range(1, 5)] == [401, 401, 401, 429]
    # Another network, and an ordinary IPv4 address, have their own count.
    assert await attempt("2001:db8:1:3::1") == 401
    assert await attempt("192.0.2.7") == 401


async def test_ldap_and_temporary_password_stay_home(admin, make_client, fake_authentik, fake_ldap):
    await _ready(admin, fake_authentik, fake_ldap)
    out = await make_client(OUTSIDE)
    r = await _ldap(out, "jordan", "authentik-wachtwoord")
    assert r.status_code == 403 and "thuisnetwerk" in r.json()["detail"]
    r = await out.post_json(
        "/auth/password/change-temporary", {"ticket": "x", "new_password": "nieuw-wachtwoord"}
    )
    assert r.status_code == 403


async def test_mfa_requirement_can_be_relaxed(admin, make_client, monkeypatch):
    await create(admin)
    monkeypatch.setattr(get_settings(), "external_login_require_mfa", False)
    out = await make_client(OUTSIDE)
    assert (await pw_login(out, "carol")).status_code == 200
    assert (await out.get("/api/v1/me")).status_code == 200
