"""Authentik is een toevoeging: een onbekende identiteit krijgt niet vanzelf een account, en je kan
een Authentik-identiteit (bv. akadmin) aan je bestaande account koppelen."""

from __future__ import annotations

from urllib.parse import parse_qs, urlsplit

import httpx
import pytest

from app.core.config import get_settings


@pytest.fixture(autouse=True)
def no_auto_create(monkeypatch):
    monkeypatch.setattr(get_settings(), "oidc_auto_create", False)
    # De meeste tests maken bewust een (leeg) account via het keuzescherm; standaard staat dat uit.
    monkeypatch.setattr(get_settings(), "oidc_new_accounts", True)


async def _flow(c, sub: str, *, email: str | None = None, **params) -> httpx.Response:
    """Het Authentik-aanmelden zoals c.login, met extra parameters op /auth/login."""
    c.fake.next_claims = {
        "sub": sub,
        "email": email or f"{sub}@example.com",
        "email_verified": True,
        "preferred_username": sub,
        "name": sub.title(),
        "groups": ["vaultx-admins"] if sub == "jordan" else [],
    }
    if params.get("link") and "ticket" not in params:
        # Linking starts with a confirmation from this session.
        start = await c.post("/auth/link/start", json={"next": "/vault"}, headers=c.mutating_headers())
        if start.status_code == 200:
            params["ticket"] = parse_qs(urlsplit(start.json()["url"]).query)["ticket"][0]
    r = await c.get("/auth/login", params={"next": "/vault", **params})
    if r.headers.get("location", "").startswith("/login?error="):
        return r
    assert r.status_code == 303, r.text
    async with httpx.AsyncClient() as idp:
        r2 = await idp.get(r.headers["location"])
    callback = urlsplit(r2.headers["location"])
    return await c.get(f"{callback.path}?{callback.query}")


async def _me(c) -> dict:
    r = await c.get("/api/v1/me")
    assert r.status_code == 200, r.text
    return r.json()


async def test_first_user_is_created_then_unknown_identities_wait(make_client):
    jordan = await make_client()
    r = await _flow(jordan, "jordan", email="jordan@example.com")
    assert r.headers["location"] == "/vault"  # lege Vault-X: de eerste gebruiker meteen
    me = await _me(jordan)
    assert me["email"] == "jordan@example.com"

    other = await make_client()
    r = await _flow(other, "akadmin", email="admin@example.org")
    assert r.status_code == 303 and r.headers["location"] == "/login/nieuw?next=%2Fvault"
    assert (await other.get("/api/v1/me")).status_code == 401
    pending = (await other.get("/auth/pending")).json()
    assert pending == {
        "username": "akadmin",
        "email": "admin@example.org",
        "name": "Akadmin",
        "can_create": True,
    }

    # Bewust een nieuw account: enkel met de CSRF-header.
    assert (await other.post("/auth/pending/create")).status_code == 403
    r = await other.post("/auth/pending/create", headers=other.mutating_headers())
    assert r.status_code == 200 and r.json()["redirect_url"] == "/"
    assert (await _me(other))["email"] == "admin@example.org"
    assert (await other.get("/auth/pending")).status_code == 404


async def test_link_after_logging_in_with_existing_account(make_client):
    jordan = await make_client()
    await _flow(jordan, "jordan", email="jordan@example.com")
    jordan_id = (await _me(jordan))["id"]

    c = await make_client()
    r = await _flow(c, "akadmin", email="admin@example.org")
    assert r.headers["location"].startswith("/login/nieuw")
    # Koppelen: eerst aanmelden met het bestaande account, dan de wachtende identiteit koppelen.
    await _flow(c, "jordan", email="jordan@example.com")
    r = await c.post("/auth/pending/link", headers=c.mutating_headers())
    assert r.status_code == 200 and r.json() == {"linked": "akadmin"}

    # Voortaan meldt akadmin aan op het account van jordan, zonder e-mail of groepen te wijzigen.
    later = await make_client()
    r = await _flow(later, "akadmin", email="admin@example.org")
    assert r.headers["location"] == "/vault"
    me = await _me(later)
    assert me["id"] == jordan_id and me["email"] == "jordan@example.com" and me["is_admin"]
    ids = (await later.get("/api/v1/me/identities")).json()
    assert ids["primary"]["username"] == "jordan"
    [linked] = ids["linked"]
    assert linked["username"] == "akadmin" and linked["last_login_at"]

    # Loskoppelen: daarna is akadmin weer onbekend.
    assert (
        await later.delete(f"/api/v1/me/identities/{linked['id']}", headers=later.mutating_headers())
    ).status_code == 204
    again = await make_client()
    assert (await _flow(again, "akadmin")).headers["location"].startswith("/login/nieuw")

    audit = (await jordan.get("/api/v1/audit", params={"action": "user.identity_linked"})).json()["items"]
    assert audit and audit[0]["details"]["identity"] == "akadmin"


async def test_link_from_settings_moves_an_empty_account(make_client):
    jordan = await make_client()
    await _flow(jordan, "jordan", email="jordan@example.com")
    users_before = len((await jordan.get("/api/v1/users")).json()["items"])

    # Het lege account van vroeger (zoals akadmin na 0741114).
    empty = await make_client()
    await _flow(empty, "akadmin", email="admin@example.org")
    await empty.post("/auth/pending/create", headers=empty.mutating_headers())
    assert len((await jordan.get("/api/v1/users")).json()["items"]) == users_before + 1

    # Mijn account > Authentik-account koppelen: aanmelden als akadmin, terug naar jordan.
    r = await _flow(jordan, "akadmin", email="admin@example.org", link="1")
    assert r.headers["location"] == "/vault?gekoppeld=1"
    assert jordan.fake.prompts[-1] == "login"  # Authentik vraagt opnieuw welk account
    # Per ongeluk weer als jordan zelf: niets gekoppeld, wel een duidelijke melding.
    r = await _flow(jordan, "jordan", email="jordan@example.com", link="1")
    assert r.headers["location"] == "/vault?gekoppeld=eigen"
    assert (await _me(jordan))["email"] == "jordan@example.com"
    # Het lege account blijft staan (nooit zelf verwijderen), gedeactiveerd en zonder identiteit.
    users = (await jordan.get("/api/v1/users")).json()["items"]
    assert len(users) == users_before + 1
    [old] = [u for u in users if u["email"] == "admin@example.org"]
    assert old["is_active"] is False
    audit = (await jordan.get("/api/v1/audit", params={"action": "user.identity_linked"})).json()["items"]
    assert audit[0]["details"]["deactivated_empty_account"]["email"] == "admin@example.org"
    # De oude sessie van het lege account werkt niet meer.
    assert (await empty.get("/api/v1/me")).status_code == 401


async def test_link_refuses_an_account_with_content(make_client):
    jordan = await make_client()
    await _flow(jordan, "jordan")
    bob = await make_client()
    await _flow(bob, "bob")
    await bob.post("/auth/pending/create", headers=bob.mutating_headers())
    assert (await bob.post_json("/api/v1/links", {"url": "https://example.org"})).status_code == 201

    r = await _flow(jordan, "bob", link="1")
    assert r.headers["location"] == "/login?error=identity_in_use&next=%2Fvault"
    assert (await _me(bob))["username"] == "bob"

    # Zonder sessie kan je niets koppelen.
    anon = await make_client()
    r = await _flow(anon, "carol", link="1")
    assert r.headers["location"].startswith("/login?error=link_no_session")


async def test_silent_background_login_shows_no_choice(make_client):
    jordan = await make_client()
    await _flow(jordan, "jordan")
    c = await make_client()
    r = await _flow(c, "akadmin", silent="only")
    assert r.headers["location"].startswith("/login?stil=1")
    assert (await c.get("/auth/pending")).status_code == 404


async def test_cli_deletes_only_an_empty_account(make_client):
    from app import cli
    from app.core.errors import VaultXError

    jordan = await make_client()
    await _flow(jordan, "jordan", email="jordan@example.com")
    for sub in ("akadmin", "bob"):
        c = await make_client()
        await _flow(c, sub)
        await c.post("/auth/pending/create", headers=c.mutating_headers())
        if sub == "bob":
            assert (await c.post_json("/api/v1/links", {"url": "https://example.org"})).status_code == 201

    with pytest.raises(VaultXError, match="links"):
        await cli.delete_empty_user("bob@example.com")
    with pytest.raises(VaultXError, match="0 accounts"):
        await cli.delete_empty_user("niemand@example.com")
    assert await cli.delete_empty_user("AKADMIN@example.com") == "akadmin@example.com"
    users = (await jordan.get("/api/v1/users")).json()["items"]
    assert {u["email"] for u in users} == {"jordan@example.com", "bob@example.com"}


async def test_no_new_accounts_via_authentik_by_default(make_client, monkeypatch):
    """Backlog 1/12: standaard koppelt Authentik enkel aan een bestaand account."""
    monkeypatch.setattr(get_settings(), "oidc_new_accounts", False)
    monkeypatch.setattr(get_settings(), "oidc_auto_create", True)  # doet zonder new_accounts niets
    jordan = await make_client()
    await _flow(jordan, "jordan", email="jordan@example.com")  # lege Vault-X: de eerste gebruiker wel
    users_before = len((await jordan.get("/api/v1/users")).json()["items"])

    c = await make_client()
    r = await _flow(c, "akadmin", email="admin@example.org")
    assert r.headers["location"].startswith("/login/nieuw")
    assert (await c.get("/auth/pending")).json()["can_create"] is False
    r = await c.post("/auth/pending/create", headers=c.mutating_headers())
    assert r.status_code == 403 and "koppel" in r.text
    assert len((await jordan.get("/api/v1/users")).json()["items"]) == users_before

    # Koppelen kan wel.
    await _flow(c, "jordan", email="jordan@example.com")
    assert (await c.post("/auth/pending/link", headers=c.mutating_headers())).status_code == 200


async def test_linking_needs_a_confirmation_from_this_session(make_client):
    """Without a ticket from /auth/link/start, or with one from another
    session, /auth/login?link=1 refuses; a ticket can't be carried over to another browser."""
    jordan = await make_client()
    await _flow(jordan, "jordan", email="jordan@example.com")
    r = await jordan.get("/auth/login", params={"link": "1", "next": "/vault"})
    assert r.headers["location"].startswith("/login?error=link_no_session")

    start = await jordan.post("/auth/link/start", json={"next": "/vault"}, headers=jordan.mutating_headers())
    ticket = parse_qs(urlsplit(start.json()["url"]).query)["ticket"][0]
    other = await make_client()
    await _flow(other, "bob", email="bob@example.com")
    r = await other.get("/auth/login", params={"link": "1", "next": "/vault", "ticket": ticket})
    assert r.headers["location"].startswith("/login?error=link_no_session")
    # The ticket of this session works.
    r = await _flow(jordan, "akadmin", email="admin@example.org", link="1", ticket=ticket)
    assert "gekoppeld=1" in r.headers["location"], r.headers["location"]


async def test_linking_with_a_password_account_needs_the_password(admin, make_client):
    from tests.test_password_login import PW, create, pw_login

    await create(admin)
    c = await make_client()
    assert (await pw_login(c, "carol", PW)).status_code == 200
    r = await c.post("/auth/link/start", json={"next": "/"}, headers=c.mutating_headers())
    assert r.status_code == 422, r.text
    r = await c.post("/auth/link/start", json={"password": "fout"}, headers=c.mutating_headers())
    assert r.status_code == 422, r.text
    r = await c.post("/auth/link/start", json={"password": PW}, headers=c.mutating_headers())
    assert r.status_code == 200 and "ticket=" in r.json()["url"]


async def test_waiting_identity_only_for_a_session_that_signed_in_after_it(make_client):
    """An older session in the browser can't take a waiting identity."""
    c = await make_client()
    await _flow(c, "jordan", email="jordan@example.com")  # first user, session now
    import asyncio

    await asyncio.sleep(1.1)
    r = await _flow(c, "akadmin", email="admin@example.org")
    assert r.headers["location"].startswith("/login/nieuw")
    r = await c.post("/auth/pending/link", headers=c.mutating_headers())
    assert r.status_code == 403, r.text


async def test_a_new_link_shows_in_the_vault_notices(make_client):
    from tests.test_vault_orgs import _person

    c, _account, _payload, _bw = await _person(make_client, "alice", [])
    r = await _flow(c, "akadmin", email="admin@example.org", link="1")
    assert "gekoppeld=1" in r.headers["location"], r.headers["location"]
    notices = (await c.get("/api/v1/me/vault/notices")).json()["notices"]
    titles = [n["title"] for n in notices if n["kind"] == "identity"]
    assert titles == ["Authentik-account gekoppeld: akadmin"]
