"""Favorite apps on My apps (plugin apps-favorieten): a personal list of applications, per user."""

from __future__ import annotations

from sqlalchemy import func, select

from app.core.db import get_sessionmaker
from app.models import AppFavorite
from tests.test_access_overview import _setup
from tests.test_plugins import _put

BASE = "/api/v1/me/apps/favorites"


async def _apps(client) -> dict[str, str]:
    """Domain -> application id of My apps."""
    return {a["domain"]: a["application_id"] for a in (await client.get("/api/v1/me/apps")).json()["apps"]}


async def _add(client, application_id: str):
    return await client.request("PUT", f"{BASE}/{application_id}", headers=client.mutating_headers())


async def _member(make_client, name: str):
    client = await make_client()
    await client.login(name, groups=["vaultx:thuis"])
    return client


async def test_favorites_are_kept_per_user_in_the_order_chosen(admin, make_client, fake_npm, fake_authentik):
    await _setup(admin, fake_npm, fake_authentik)
    eva = await _member(make_client, "eva")
    gast = await _member(make_client, "gast")
    apps = await _apps(eva)
    assert (await eva.get(BASE)).json() == {"application_ids": []}

    for domain in ("wiki.domain.be", "pve.domain.be"):
        r = await _add(eva, apps[domain])
        assert r.status_code == 204, r.text
    # Twice the same (a second tab) changes nothing.
    assert (await _add(eva, apps["wiki.domain.be"])).status_code == 204
    assert (await eva.get(BASE)).json()["application_ids"] == [apps["wiki.domain.be"], apps["pve.domain.be"]]
    assert (await gast.get(BASE)).json() == {"application_ids": []}, "a favorite is personal"

    r = await eva.delete_(f"{BASE}/{apps['wiki.domain.be']}")
    assert r.status_code == 204, r.text
    assert (await eva.delete_(f"{BASE}/{apps['wiki.domain.be']}")).status_code == 204, "already gone"
    assert (await eva.get(BASE)).json()["application_ids"] == [apps["pve.domain.be"]]


async def test_only_an_application_of_your_own_organization(admin, make_client, fake_npm, fake_authentik):
    await _setup(admin, fake_npm, fake_authentik)
    eva = await _member(make_client, "eva")
    apps = await _apps(eva)
    outsider = await make_client()
    await outsider.login("vreemde")

    r = await _add(outsider, apps["wiki.domain.be"])
    assert r.status_code == 404, "whether the application exists stays unknown to an outsider"
    assert (await _add(eva, "00000000-0000-0000-0000-000000000000")).status_code == 404
    assert (await _add(eva, "not-an-id")).status_code == 422
    assert (await outsider.get(BASE)).json() == {"application_ids": []}

    anonymous = await make_client()
    assert (await anonymous.get(BASE)).status_code == 401
    # A change needs the same header as every other change from the browser.
    assert (await eva.request("PUT", f"{BASE}/{apps['wiki.domain.be']}")).status_code == 403


async def test_a_favorite_goes_with_the_application_and_with_the_membership(
    admin, make_client, fake_npm, fake_authentik
):
    await _setup(admin, fake_npm, fake_authentik)
    eva = await _member(make_client, "eva")
    apps = await _apps(eva)
    for domain in ("wiki.domain.be", "status.domain.be"):
        assert (await _add(eva, apps[domain])).status_code == 204

    [org] = [o for o in (await admin.get("/api/v1/organizations")).json()["items"] if o["slug"] == "thuis"]
    r = await admin.delete_(f"/api/v1/organizations/{org['id']}/applications/{apps['status.domain.be']}")
    assert r.status_code == 204, r.text
    assert (await eva.get(BASE)).json()["application_ids"] == [apps["wiki.domain.be"]]

    # No longer a member of the organization: the favorite is not listed (and comes back with the membership).
    await eva.login("eva", groups=[])
    assert (await eva.get(BASE)).json() == {"application_ids": []}
    async with get_sessionmaker()() as db:
        assert await db.scalar(select(func.count()).select_from(AppFavorite)) == 1


async def test_off_with_its_plugin_and_with_my_apps(admin, make_client, fake_npm, fake_authentik):
    await _setup(admin, fake_npm, fake_authentik)
    eva = await _member(make_client, "eva")
    apps = await _apps(eva)
    assert (await _add(eva, apps["wiki.domain.be"])).status_code == 204

    assert (await _put(admin, {"apps-favorieten": False})).status_code == 200
    assert (await eva.get(BASE)).status_code == 404
    assert (await _add(eva, apps["pve.domain.be"])).status_code == 404
    assert (await eva.get("/api/v1/me/apps")).status_code == 200, "My apps itself stays"

    # Back on: what was chosen is still there.
    assert (await _put(admin, {"apps-favorieten": True})).status_code == 200
    assert (await eva.get(BASE)).json()["application_ids"] == [apps["wiki.domain.be"]]

    # Without My apps (plugin authentik) there are no favorites either.
    assert (await _put(admin, {"authentik": False})).status_code == 200
    assert (await eva.get(BASE)).status_code == 404
