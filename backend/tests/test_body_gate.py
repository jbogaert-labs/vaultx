"""A large body is only read after the sign-in (app/core/body_gate.py)."""

from __future__ import annotations

import json

import pytest

from app.core.body_gate import LARGE_BODY
from tests.test_vault_orgs import _person

BIG = 5 * LARGE_BODY


async def _send(app, method: str, path: str, headers: dict[str, str], chunks: list[bytes] | None = None):
    """Call the app directly and count how much of the body it asks for."""
    left = list(chunks or [])
    read = 0
    out: dict = {"body": b""}

    async def receive():
        nonlocal read
        if not left:
            raise AssertionError("the body was read")
        part = left.pop(0)
        read += len(part)
        return {"type": "http.request", "body": part, "more_body": bool(left)}

    async def send(message):
        if message["type"] == "http.response.start":
            out["status"] = message["status"]
            out["headers"] = dict(message["headers"])
        else:
            out["body"] += message.get("body", b"")

    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method,
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": [(k.lower().encode(), v.encode()) for k, v in headers.items()],
        "client": ("127.0.0.1", 1234),
        "server": ("testserver", 80),
        "app": app,
    }
    await app(scope, receive, send)
    return out, read


@pytest.mark.parametrize(
    ("method", "path", "key"),
    [
        ("POST", "/api/ciphers/import", "message"),
        ("POST", "/api/ciphers/7e0f7d1c-9d5e-4c57-9f0c-5a3a6a1f0f11/attachment", "message"),
        ("POST", "/api/v1/me/notes", "detail"),
        ("POST", "/api/v1/links/import", "detail"),
        ("PUT", "/api/vaultx/links/bar", "detail"),
        ("POST", "/api/linkwarden/api/v1/archives/1", "response"),
    ],
)
@pytest.mark.parametrize("token", [None, "Bearer not-a-token"])
async def test_large_body_is_not_read_without_a_sign_in(app, method, path, key, token):
    headers = {"Content-Length": str(BIG), "Content-Type": "application/json"}
    if token:
        headers["Authorization"] = token
    out, read = await _send(app, method, path, headers)
    assert out["status"] == 401 and read == 0
    assert json.loads(out["body"])[key]
    assert out["headers"][b"connection"] == b"close"


async def test_unknown_length_stops_at_the_limit(app):
    part = b" " * (LARGE_BODY // 2)
    headers = {"Transfer-Encoding": "chunked", "Content-Type": "application/json"}
    out, read = await _send(app, "POST", "/api/ciphers/import", headers, [part] * 20)
    assert out["status"] in (400, 401)
    assert read <= LARGE_BODY + len(part)


async def test_signed_in_large_requests_still_arrive(make_client):
    jordan, _, _, bw = await _person(make_client, "jordan", [])
    data = json.dumps({"ciphers": [], "folders": [], "folderRelationships": [], "x": "y" * LARGE_BODY})
    r = await jordan.post(
        "/api/ciphers/import", content=data, headers={**bw, "Content-Type": "application/json"}
    )
    assert r.status_code == 200, r.text
    # The web interface, with its session: the answer of the route itself.
    r = await jordan.post_json("/api/v1/me/notes", {"content": "x" * (2 * LARGE_BODY)})
    assert r.status_code in (400, 422)
    # Without the CSRF header the session does not count for a change.
    r = await jordan.post("/api/v1/me/notes", json={"content": "x" * (2 * LARGE_BODY)})
    assert r.status_code == 403


async def test_small_requests_are_not_checked_twice(app, make_client, monkeypatch):
    async def never(scope):
        raise AssertionError("small body")

    monkeypatch.setattr("app.core.body_gate._check_sign_in", never)
    c = await make_client()
    r = await c.post("/api/v1/me/notes", json={"content": "x"})
    assert r.status_code == 401
