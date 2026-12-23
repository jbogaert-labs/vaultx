"""Uitsluitingsteller: atomair in SQL, ook bij gelijktijdige foute pogingen."""

from __future__ import annotations

import asyncio
import time

from sqlalchemy import select, update

from app.core.config import get_settings
from app.core.db import get_sessionmaker
from app.models import User, VaultAccount
from app.services import totp
from app.services.lockout import count_failure
from tests.test_bitwarden_parity import _enable_2fa
from tests.test_password_login import PW, create, pw_login
from tests.test_vault import enroll, token


async def _carol_id():
    async with get_sessionmaker()() as db:
        return (await db.execute(select(User.id).where(User.username == "carol"))).scalar_one()


async def _fail_once(uid, max_failed=100) -> bool:
    async with get_sessionmaker()() as db:
        user = await db.get(User, uid)
        await asyncio.sleep(0)  # iedereen leest eerst de oude waarde
        locked = await count_failure(db, user, max_failed=max_failed, lockout_minutes=15)
        user.display_name = user.display_name  # een andere wijziging mag de teller niet overschrijven
        await db.commit()
        return locked


async def test_concurrent_failures_all_count(admin):
    await create(admin)
    uid = await _carol_id()
    await asyncio.gather(*(_fail_once(uid) for _ in range(8)))
    async with get_sessionmaker()() as db:
        assert (await db.get(User, uid)).failed_logins == 8


async def test_locks_on_the_limit_and_resets_counter(admin):
    await create(admin)
    uid = await _carol_id()
    results = [await _fail_once(uid, max_failed=3) for _ in range(3)]
    assert results == [False, False, True]
    async with get_sessionmaker()() as db:
        user = await db.get(User, uid)
        assert user.failed_logins == 0 and user.locked_until is not None


def _wrong(secret: str) -> str:
    """A code that is not valid around now."""
    near = {totp.code_at(secret, time.time() + d) for d in (-60, -30, 0, 30, 60)}
    return next(c for c in ("111111", "222222", "333333", "444444", "555555", "666666") if c not in near)


async def _vault_with_app(make_client, monkeypatch):
    monkeypatch.setattr(get_settings(), "vault_max_failed_logins", 4)
    c = await make_client()
    account = await enroll(c, "jordan")
    secret, recovery = await _enable_2fa(c, account)

    async def off(**step):
        return await c.post_json(
            "/api/v1/me/vault/2fa/disable", {"master_password_hash": account.password_hash, **step}
        )

    async def unlock():
        return await c.post_json("/api/v1/me/vault/unlock", {"master_password_hash": account.password_hash})

    return c, account, secret, recovery, off, unlock


async def test_wrong_vault_codes_keep_counting_after_an_unlock(make_client, monkeypatch):
    c, account, secret, _, off, unlock = await _vault_with_app(make_client, monkeypatch)
    wrong = {"code": _wrong(secret)}
    # Two in the web interface, one in an app, and the vault opened in between: still one count.
    assert (await off(**wrong)).status_code == 422
    assert (await off(**wrong)).status_code == 422
    assert (await unlock()).status_code == 200
    r = await token(
        c, account.email, account.password_hash, twoFactorProvider="0", twoFactorToken=wrong["code"]
    )
    assert r.status_code == 400
    assert (await unlock()).status_code == 200
    assert (await off(**wrong)).status_code == 422
    # The fourth locks the vault: also the right code and the master password have to wait.
    assert (await off(code=totp.code_at(secret, time.time() + 30))).status_code == 403
    assert (await unlock()).status_code == 403

    # After the lock the count starts again, and the right code works.
    async with get_sessionmaker()() as db:
        await db.execute(update(VaultAccount).values(locked_until=None))
        await db.commit()
    assert (await off(**wrong)).status_code == 422
    assert (await off(code=totp.code_at(secret, time.time() + 30))).status_code == 204


async def test_a_right_vault_code_starts_the_count_again(make_client, monkeypatch):
    c, account, secret, recovery, off, unlock = await _vault_with_app(make_client, monkeypatch)
    proof = {"master_password_hash": account.password_hash}
    for _ in range(3):
        assert (await off(code=_wrong(secret))).status_code == 422
        assert (await unlock()).status_code == 200
    r = await c.post_json("/api/v1/me/vault/api-key", {**proof, "code": recovery})
    assert r.status_code == 200, r.text
    for _ in range(3):
        assert (await off(code=_wrong(secret))).status_code == 422
        assert (await unlock()).status_code == 200
    # A forgotten code is no guess: that never locks someone who knows the master password.
    for _ in range(5):
        assert (await off()).status_code == 422
        assert (await unlock()).status_code == 200


async def test_deleting_the_vault_waits_for_the_lock(make_client, monkeypatch):
    c, _, secret, recovery, _, _ = await _vault_with_app(make_client, monkeypatch)
    for _ in range(4):
        assert (await c.post_json("/api/v1/me/vault/reset", {"code": _wrong(secret)})).status_code == 422
    r = await c.post_json("/api/v1/me/vault/reset", {"code": recovery})
    assert r.status_code == 403, r.text
    assert (await c.get("/api/v1/me/vault")).json()["enrolled"] is True


async def test_wrong_login_codes_keep_counting_after_a_password_change(admin, make_client):
    await create(admin)
    c = await make_client()
    assert (await pw_login(c, "carol")).status_code == 200
    secret = (await c.post_json("/api/v1/me/login-totp/start", {"password": PW})).json()["secret"]
    r = await c.post_json("/api/v1/me/login-totp/confirm", {"code": totp.code_at(secret)})
    assert r.status_code == 200, r.text
    recovery = r.json()["recovery_code"]

    async def remove(password, **step):
        return await c.post_json("/api/v1/me/login-totp/remove", {"password": password, **step})

    async def change(old, new):
        return await c.post_json("/api/v1/me/password", {"current_password": old, "new_password": new})

    for _ in range(3):
        assert (await remove(PW, code=_wrong(secret))).status_code == 422
    assert (await change(PW, f"{PW}-2")).status_code == 200
    # The fourth is one at the login itself, the fifth locks the account.
    other = await make_client()
    step = (await pw_login(other, "carol", f"{PW}-2")).json()
    r = await other.post_json(
        "/auth/password/second-step", {"ticket": step["ticket"], "code": _wrong(secret)}
    )
    assert r.status_code == 401
    assert (await remove(f"{PW}-2", code=_wrong(secret))).status_code == 422
    assert (await remove(f"{PW}-2", recovery_code=recovery)).status_code == 429

    async with get_sessionmaker()() as db:
        await db.execute(update(User).where(User.username == "carol").values(locked_until=None))
        await db.commit()
    assert (await remove(f"{PW}-2", recovery_code=recovery)).status_code == 204


async def test_logins_at_the_same_moment_share_the_limit(admin, make_client, monkeypatch):
    """The right password that is still being checked when the others lock the account has to wait too."""
    from app.services import password_login

    check = password_login.verify_password

    def slow_when_right(password, stored):
        ok = check(password, stored)
        if ok:
            time.sleep(1.5)
        return ok

    await create(admin)
    monkeypatch.setattr(password_login, "verify_password", slow_when_right)
    clients = [await make_client() for _ in range(7)]
    guesses = [PW] + ["fout"] * 6
    rs = await asyncio.gather(
        *(pw_login(c, "carol", password=g) for c, g in zip(clients, guesses, strict=True))
    )
    assert [r.status_code for r in rs] == [401] * 7
    async with get_sessionmaker()() as db:
        assert (await db.get(User, await _carol_id())).locked_until is not None


async def test_requests_of_one_session_at_the_same_moment_share_the_limit(admin, make_client):
    await create(admin)
    c = await make_client()
    assert (await pw_login(c, "carol")).status_code == 200
    secret = (await c.post_json("/api/v1/me/login-totp/start", {"password": PW})).json()["secret"]
    r = await c.post_json("/api/v1/me/login-totp/confirm", {"code": totp.code_at(secret)})
    assert r.status_code == 200, r.text

    remove = {"password": PW, "code": _wrong(secret)}
    rs = await asyncio.gather(*(c.post_json("/api/v1/me/login-totp/remove", remove) for _ in range(12)))
    assert sorted(r.status_code for r in rs) == [422] * 5 + [429] * 7

    async with get_sessionmaker()() as db:
        await db.execute(update(User).where(User.username == "carol").values(locked_until=None))
        await db.commit()
    change = {"current_password": "fout", "new_password": f"{PW}-2"}
    rs = await asyncio.gather(*(c.post_json("/api/v1/me/password", change) for _ in range(12)))
    assert sorted(r.status_code for r in rs) == [422] * 5 + [429] * 7
