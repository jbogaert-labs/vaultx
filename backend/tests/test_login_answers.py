"""Security review VX-10 / VX-19: login answers don't reveal which accounts exist, and anonymous
failures don't fill the audit log."""

from __future__ import annotations

from tests.test_password_login import PW, create, pw_login


async def test_a_locked_account_answers_like_an_unknown_name(admin, make_client):
    await create(admin)
    c = await make_client()
    for _ in range(5):
        await pw_login(c, "carol", "fout-wachtwoord")
    wrong = await pw_login(c, "carol", "fout-wachtwoord")
    unknown = await pw_login(c, "niemand", "fout-wachtwoord")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json()["detail"] == unknown.json()["detail"]
    # Only the right password learns about the lock.
    right = await pw_login(c, "carol", PW)
    assert right.status_code == 429, right.text


async def test_unknown_vault_email_is_not_written_to_the_audit_log(admin, make_client):
    before = (await admin.get("/api/v1/audit", params={"action": "vault.login"})).json()["items"]
    c = await make_client()
    r = await c.post(
        "/identity/connect/token",
        data={
            "grant_type": "password",
            "username": "nobody@example.com",
            "password": "aGFzaA==",
            "scope": "api offline_access",
            "client_id": "web",
            "deviceType": "9",
            "deviceIdentifier": "0f9a6f8e-6d65-4c8b-9b1e-6a3f1b1c2d3e",
            "deviceName": "test",
        },
    )
    assert r.status_code == 400, r.text
    after = (await admin.get("/api/v1/audit", params={"action": "vault.login"})).json()["items"]
    assert len(after) == len(before)
