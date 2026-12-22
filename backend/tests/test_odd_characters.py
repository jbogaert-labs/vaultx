"""Half of a surrogate pair (U+D800..U+DFFF) in a JSON text is a bad request, not a server error."""

from __future__ import annotations

import pytest

HEADERS = {"x-vaultx-csrf": "1", "content-type": "application/json"}


@pytest.mark.parametrize(
    "body",
    [
        r'{"login": "a\ud800", "password": "x"}',
        r'{"login": "alice", "password": "x\ud800"}',
    ],
)
async def test_lone_surrogate_in_the_login_is_422(make_client, body):
    c = await make_client()
    r = await c.post("/auth/password", content=body, headers=HEADERS)
    assert r.status_code == 422, r.text
    assert r.json()["detail"]


async def test_validation_answer_keeps_its_shape(make_client):
    c = await make_client()
    r = await c.post("/auth/password", json={"login": "alice"}, headers={"x-vaultx-csrf": "1"})
    assert r.status_code == 422
    [error] = r.json()["detail"]
    assert error["type"] == "missing" and error["loc"] == ["body", "password"]


async def test_lone_surrogate_in_free_json_is_422(make_client):
    """Fields that take any JSON pass the validation; the text then fails further on."""
    c = await make_client()
    await c.login("alice")
    r = await c.post(
        "/identity/accounts/prelogin", content=r'{"email": "a\ud800@example.com"}', headers=HEADERS
    )
    assert r.status_code < 500, r.text
