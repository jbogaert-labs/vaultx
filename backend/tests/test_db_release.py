"""No database connection stays in use while Vault-X waits for another server."""

from __future__ import annotations

import asyncio

import httpx
from sqlalchemy import event

from app.core.config import get_settings
from app.core.db import get_engine, get_sessionmaker
from app.services import twofa_directory
from app.services.doctor import run_checks


def _watch(monkeypatch) -> list[str]:
    """The addresses that were called while this task held a connection."""
    held: dict[int, asyncio.Task | None] = {}
    busy: list[str] = []
    pool = get_engine().sync_engine.pool
    event.listen(pool, "checkout", lambda _c, rec, _p: held.update({id(rec): asyncio.current_task()}))
    event.listen(pool, "checkin", lambda _c, rec: held.pop(id(rec), None))
    original = httpx.AsyncClient.send

    async def send(self, request, **kwargs):
        if request.url.host != "testserver" and asyncio.current_task() in held.values():
            busy.append(str(request.url))
        return await original(self, request, **kwargs)

    monkeypatch.setattr(httpx.AsyncClient, "send", send)
    return busy


async def test_doctor_and_setup_pages_release_the_connection(
    admin, make_client, fake_npm, fake_authentik, monkeypatch
):
    org = (await admin.post_json("/api/v1/organizations", {"slug": "acme", "name": "Acme"})).json()
    busy = _watch(monkeypatch)
    async with get_sessionmaker()() as db:
        await run_checks(db, get_settings())
    r = await admin.post_json(
        f"/api/v1/organizations/{org['id']}/ldap/preview", {"base_dn": "dc=example,dc=com", "access": "all"}
    )
    assert r.status_code == 200, r.text
    assert (await admin.get("/api/v1/sso-beheer")).status_code in (200, 404)
    assert busy == []


async def test_the_2fa_list_is_claimed_before_it_is_fetched(monkeypatch):
    busy = _watch(monkeypatch)
    seen = []

    async def fetch() -> dict:
        async with get_sessionmaker()() as other:
            seen.append((await twofa_directory.refresh(other))[1])
        return {"example.com": {}}

    monkeypatch.setattr(twofa_directory, "fetch", fetch)
    async with get_sessionmaker()() as db:
        assert (await twofa_directory.refresh(db))[1] == "opgehaald"
    assert seen == ["vers"] and busy == []
