"""Security review VX-11: names from the identity provider never take over or block the login name
of another account."""

from __future__ import annotations

from tests.test_password_login import PW, create, pw_login


async def test_idp_names_that_belong_to_another_account_are_not_copied(admin, make_client):
    await create(admin)  # local account carol / carol@example.com
    mallory = await make_client()
    # Mallory renames herself in the identity provider to carol's username and e-mail address.
    r = await mallory.login("mallory", email="carol@example.com", extra={"preferred_username": "Carol"})
    assert r.status_code in (302, 303, 307), r.text
    me = (await mallory.get("/api/v1/me")).json()
    assert me["email"] != "carol@example.com" and (me.get("username") or "").lower() != "carol"

    # Carol's local login keeps working, by username and by e-mail address.
    for login in ("carol", "carol@example.com"):
        r = await pw_login(await make_client(), login, PW)
        assert r.status_code == 200, (login, r.text)

    items = (await admin.get("/api/v1/audit", params={"action": "user.login_name_conflict"})).json()["items"]
    assert {i["details"]["field"] for i in items} == {"email", "username"}
    assert all(i["outcome"] == "denied" for i in items)


async def test_own_names_still_follow_the_identity_provider(make_client):
    c = await make_client()
    await c.login("nina")
    await c.login("nina", email="nina.new@example.com", extra={"preferred_username": "nina2"})
    me = (await c.get("/api/v1/me")).json()
    assert me["email"] == "nina.new@example.com"
