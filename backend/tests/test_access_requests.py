"""F4: toegang aanvragen, goedkeuren in een Authentik-groep, en tijdelijke toegang die afloopt."""

from __future__ import annotations

from sqlalchemy import text

from app.core.config import get_settings
from app.core.db import get_engine
from app.services.access_requests import expire_due
from app.services.authentik_client import AuthentikClient
from tests.conftest import AUTHENTIK_TOKEN
from tests.test_access_overview import _setup


async def _members(fake_authentik, name: str) -> set[str]:
    g = fake_authentik.group(name)
    return {fake_authentik.users[u]["username"] for u in g["users"]}


async def test_request_approve_expire(admin, make_client, fake_npm, fake_authentik):
    base = await _setup(admin, fake_npm, fake_authentik)
    org_id = base.split("/")[4]
    for u in fake_authentik.users.values():
        u["uid"] = u["username"]
    gast = await make_client()
    await gast.login("gast", groups=["vaultx:thuis"])

    # pve laat gast niet binnen: aanvragen kan.
    mine = (await gast.get("/api/v1/me/apps")).json()
    [pve] = mine["requestable"]
    assert pve["name"] and not pve["pending"]
    r = await gast.post_json(
        "/api/v1/me/access-requests", {"application_id": pve["application_id"], "reason": "nodig"}
    )
    assert r.status_code == 201, r.text
    again = await gast.post_json("/api/v1/me/access-requests", {"application_id": pve["application_id"]})
    assert again.status_code == 409
    assert (await gast.get("/api/v1/me/apps")).json()["requestable"][0]["pending"]

    # Het dashboard van de beheerder meldt het; gast mag zelf niet beslissen.
    warnings = (await admin.get("/api/v1/dashboard")).json()["warnings"]
    [waiting] = [w for w in warnings if w["kind"] == "access_request"]
    # Rechtstreeks naar de kaart met aanvragen op Toegang (backlog 241).
    assert waiting["link"] == f"/toegang?organization_id={org_id}#aanvragen"
    url = f"/api/v1/organizations/{org_id}/access-requests"
    assert (await gast.get(url)).status_code == 403
    out = (await admin.get(url)).json()
    [req] = out["requests"]
    assert out["groups"][pve["application_id"]] == ["admins"]

    # Een groep die niet aan de app hangt: geweigerd. Met admins voor 7 dagen: gast zit erin.
    bad = await admin.post_json(f"{url}/{req['id']}/decide", {"approve": True, "group": "oudste"})
    assert bad.status_code == 422
    r = await admin.post_json(f"{url}/{req['id']}/decide", {"approve": True, "group": "admins", "days": 7})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "approved" and r.json()["expires_at"]
    assert "gast" in await _members(fake_authentik, "admins")
    assert {a["domain"] for a in (await gast.get("/api/v1/me/apps")).json()["apps"]} >= {"pve.domain.be"}

    # Einddatum voorbij: de planner haalt gast er weer uit.
    async with get_engine().begin() as conn:
        await conn.execute(text("UPDATE access_requests SET expires_at = now() - interval '1 minute'"))

    def factory():
        return AuthentikClient("http://authentik.test", AUTHENTIK_TOKEN, transport=fake_authentik.transport)

    assert await expire_due(get_settings(), factory) == 1
    assert "gast" not in await _members(fake_authentik, "admins")
    assert "jordan" in await _members(fake_authentik, "admins"), "de anderen blijven"
    [done] = (await gast.get("/api/v1/me/access-requests")).json()
    assert done["status"] == "expired" and done["ended_at"]
    assert await expire_due(get_settings(), factory) == 0

    audit = (await admin.get("/api/v1/audit")).json()["items"]
    assert {"access_request.create", "access_request.approve", "access_request.expire"} <= {
        e["action"] for e in audit
    }


async def test_deny_revoke_and_existing_member(admin, make_client, fake_npm, fake_authentik):
    base = await _setup(admin, fake_npm, fake_authentik)
    org_id = base.split("/")[4]
    url = f"/api/v1/organizations/{org_id}/access-requests"
    for u in fake_authentik.users.values():
        u["uid"] = u["username"]
    gast = await make_client()
    await gast.login("gast", groups=["vaultx:thuis"])
    app_id = (await gast.get("/api/v1/me/apps")).json()["requestable"][0]["application_id"]

    await gast.post_json("/api/v1/me/access-requests", {"application_id": app_id})
    [req] = (await admin.get(url)).json()["requests"]
    r = await admin.post_json(f"{url}/{req['id']}/decide", {"approve": False})
    assert r.json()["status"] == "denied" and "gast" not in await _members(fake_authentik, "admins")

    # Zonder einddatum, daarna met de hand intrekken.
    await gast.post_json("/api/v1/me/access-requests", {"application_id": app_id})
    [req] = (await admin.get(url)).json()["requests"]
    await admin.post_json(f"{url}/{req['id']}/decide", {"approve": True, "group": "admins"})
    assert "gast" in await _members(fake_authentik, "admins")
    r = await admin.post_json(f"{url}/{req['id']}/revoke", {})
    assert r.json()["status"] == "revoked" and "gast" not in await _members(fake_authentik, "admins")

    # Zat de gebruiker al in de groep, dan haalt intrekken hem er niet uit.
    gast_pk = next(pk for pk, u in fake_authentik.users.items() if u["username"] == "gast")
    await gast.post_json("/api/v1/me/access-requests", {"application_id": app_id})
    [req] = (await admin.get(url)).json()["requests"]
    fake_authentik.group("admins")["users"].append(gast_pk)
    await admin.post_json(f"{url}/{req['id']}/decide", {"approve": True, "group": "admins"})
    await admin.post_json(f"{url}/{req['id']}/revoke", {})
    assert "gast" in await _members(fake_authentik, "admins")


async def test_approve_refused_when_user_left_the_organization(admin, make_client, fake_npm, fake_authentik):
    base = await _setup(admin, fake_npm, fake_authentik)
    org_id = base.split("/")[4]
    url = f"/api/v1/organizations/{org_id}/access-requests"
    gast = await make_client()
    await gast.login("gast", groups=["vaultx:thuis"])
    app_id = (await gast.get("/api/v1/me/apps")).json()["requestable"][0]["application_id"]
    await gast.post_json("/api/v1/me/access-requests", {"application_id": app_id})
    async with get_engine().begin() as conn:
        await conn.execute(
            text("DELETE FROM memberships WHERE user_id = (SELECT id FROM users WHERE username = 'gast')")
        )
    [req] = (await admin.get(url)).json()["requests"]
    r = await admin.post_json(f"{url}/{req['id']}/decide", {"approve": True, "group": "admins"})
    assert r.status_code == 422 and "niet (meer) actief" in r.json()["detail"]
    assert "gast" not in await _members(fake_authentik, "admins")


async def test_org_admin_cannot_approve_into_an_instance_admin_group(
    admin, make_client, fake_npm, fake_authentik
):
    """An organization admin approves access requests, but never into the instance-admin group
    (VAULTX_OIDC_ADMIN_GROUPS): that would make the requester an instance administrator at the next
    sign-in. The group isn't offered and approving into it is refused; only an instance admin may."""
    base = await _setup(admin, fake_npm, fake_authentik)
    org_id = base.split("/")[4]
    for u in fake_authentik.users.values():
        u["uid"] = u["username"]
    # The admin group is bound to the pve app too, next to 'admins'.
    beheer = fake_authentik.add_group("vaultx-admins")
    fake_authentik.bind("pve", group=beheer["pk"])
    # mallory manages the organization but is not an instance admin, and has an Authentik account.
    fake_authentik.add_person("mallory", uid="mallory")
    mallory = await make_client()
    await mallory.login("mallory", groups=["vaultx:thuis:admin"])
    assert not (await mallory.get("/api/v1/me")).json()["is_admin"]

    app_id = (await mallory.get("/api/v1/me/apps")).json()["requestable"][0]["application_id"]
    await mallory.post_json("/api/v1/me/access-requests", {"application_id": app_id})
    url = f"/api/v1/organizations/{org_id}/access-requests"
    out = (await mallory.get(url)).json()
    # The admin group is not offered to a non-instance-admin; a normal group still is.
    assert out["groups"][app_id] == ["admins"]
    [req] = out["requests"]
    r = await mallory.post_json(f"{url}/{req['id']}/decide", {"approve": True, "group": "vaultx-admins"})
    assert r.status_code == 422, r.text
    assert "beheerrechten over de hele installatie" in r.json()["detail"]
    assert "mallory" not in await _members(fake_authentik, "vaultx-admins")
    # The request stays open and an instance admin can still approve into the admin group.
    r = await admin.post_json(f"{url}/{req['id']}/decide", {"approve": True, "group": "vaultx-admins"})
    assert r.status_code == 200, r.text
    assert "mallory" in await _members(fake_authentik, "vaultx-admins")


def _factory(fake_authentik):
    return lambda: AuthentikClient(
        "http://authentik.test", AUTHENTIK_TOKEN, transport=fake_authentik.transport
    )


async def _request(admin, make_client, fake_npm, fake_authentik):
    base = await _setup(admin, fake_npm, fake_authentik)
    url = f"/api/v1/organizations/{base.split('/')[4]}/access-requests"
    gast = await make_client()
    await gast.login("gast", groups=["vaultx:thuis"])
    app_id = (await gast.get("/api/v1/me/apps")).json()["requestable"][0]["application_id"]
    r = await gast.post_json("/api/v1/me/access-requests", {"application_id": app_id})
    assert r.status_code == 201, r.text
    [req] = (await admin.get(url)).json()["requests"]
    return gast, f"{url}/{req['id']}"


async def _sql(statement: str) -> None:
    async with get_engine().begin() as conn:
        await conn.execute(text(statement))


async def test_ending_that_was_interrupted_is_picked_up_again(admin, make_client, fake_npm, fake_authentik):
    """De node viel uit terwijl ze de toegang wegnam: vroeger bleef de toegang dan voor altijd staan."""
    gast, url = await _request(admin, make_client, fake_npm, fake_authentik)
    r = await admin.post_json(url + "/decide", {"approve": True, "group": "admins", "days": 7})
    assert r.status_code == 200, r.text
    await _sql("UPDATE access_requests SET status = 'ending', ended_at = now(), expires_at = now()")
    assert await expire_due(get_settings(), _factory(fake_authentik)) == 0, "een andere node is bezig"
    await _sql("UPDATE access_requests SET ended_at = now() - interval '10 minutes'")
    assert await expire_due(get_settings(), _factory(fake_authentik)) == 1
    assert "gast" not in await _members(fake_authentik, "admins")
    [done] = (await gast.get("/api/v1/me/access-requests")).json()
    assert done["status"] == "expired"


async def test_ending_when_the_group_is_gone(admin, make_client, fake_npm, fake_authentik):
    gast, url = await _request(admin, make_client, fake_npm, fake_authentik)
    r = await admin.post_json(url + "/decide", {"approve": True, "group": "admins", "days": 7})
    assert r.status_code == 200, r.text
    await _sql(
        "UPDATE access_requests SET expires_at = now(), group_pk = '00000000-0000-4000-8000-000000000000'"
    )
    assert await expire_due(get_settings(), _factory(fake_authentik)) == 1
    [done] = (await gast.get("/api/v1/me/access-requests")).json()
    assert done["status"] == "expired"


async def test_approval_after_someone_else_denied_leaves_no_access(
    admin, make_client, fake_npm, fake_authentik, monkeypatch
):
    _, url = await _request(admin, make_client, fake_npm, fake_authentik)
    original = AuthentikClient.add_user_to_group

    async def add(self, group, user):
        await original(self, group, user)
        await _sql("UPDATE access_requests SET status = 'denied'")

    monkeypatch.setattr(AuthentikClient, "add_user_to_group", add)
    r = await admin.post_json(url + "/decide", {"approve": True, "group": "admins", "days": 7})
    assert r.status_code == 422, r.text
    assert "gast" not in await _members(fake_authentik, "admins")


async def test_two_admins_approving_at_once_still_ends_the_access(
    admin, make_client, fake_npm, fake_authentik, monkeypatch
):
    """The second admin sees the membership the first one just added. It must not count as a membership from
    before the request: then the user stayed in the group after the end date."""
    _, url = await _request(admin, make_client, fake_npm, fake_authentik)
    original = AuthentikClient.add_user_to_group
    body = {"approve": True, "group": "admins", "days": 7}
    second = []

    async def add(self, group, user):
        await original(self, group, user)
        second.append(await admin.post_json(url + "/decide", body))

    monkeypatch.setattr(AuthentikClient, "add_user_to_group", add)
    r = await admin.post_json(url + "/decide", body)
    assert (r.status_code, [x.status_code for x in second]) == (422, [200]), r.text
    assert "zat al in" in str(second[0].json()), "the race was not reached"
    assert "gast" in await _members(fake_authentik, "admins")
    await _sql("UPDATE access_requests SET expires_at = now()")
    assert await expire_due(get_settings(), _factory(fake_authentik)) == 1
    assert "gast" not in await _members(fake_authentik, "admins")
