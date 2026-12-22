"""Security review VX-16: on https the session cookie uses the __Host- prefix, so a sibling origin
can't plant or overwrite it; plain http on the LAN keeps the old name."""

from __future__ import annotations

from app.core.config import get_settings
from tests.test_password_login import create, pw_login

LAN_HTTPS = "https://192.168.1.160"
LAN_HTTP = "http://192.168.1.160"


def _set_cookie(r) -> str:
    return "\n".join(v for k, v in r.headers.multi_items() if k.lower() == "set-cookie")


async def test_https_session_cookie_has_host_prefix(admin, make_client, monkeypatch):
    monkeypatch.setattr(get_settings(), "cookie_secure", True)
    await create(admin)
    name = get_settings().session_cookie_name
    c = await make_client(LAN_HTTPS)
    r = await pw_login(c, "carol")
    assert r.status_code == 200, r.text
    header = _set_cookie(r)
    assert f"__Host-{name}=" in header
    cookie = next(line for line in header.splitlines() if line.startswith(f"__Host-{name}="))
    assert "Secure" in cookie and "Path=/" in cookie and "Domain" not in cookie and "HttpOnly" in cookie
    assert (await c.get("/api/v1/me")).status_code == 200

    # A plain-named cookie on https is ignored, even with a valid token (cookie tossing).
    token = c.cookies.get(f"__Host-{name}")
    tossed = await make_client(LAN_HTTPS)
    r = await tossed.get("/api/v1/me", headers={"Cookie": f"{name}={token}"})
    assert r.status_code == 401

    # Logging out clears the cookie.
    r = await c.post("/auth/logout", headers={"X-VaultX-CSRF": "1"})
    assert f"__Host-{name}=" in _set_cookie(r)
    assert (await c.get("/api/v1/me")).status_code == 401


async def test_plain_http_on_the_lan_keeps_the_plain_name(admin, make_client, monkeypatch):
    monkeypatch.setattr(get_settings(), "cookie_secure", True)
    await create(admin)
    name = get_settings().session_cookie_name
    c = await make_client(LAN_HTTP)
    r = await pw_login(c, "carol")
    assert r.status_code == 200, r.text
    assert f"{name}=" in _set_cookie(r) and "__Host-" not in _set_cookie(r)
    assert (await c.get("/api/v1/me")).status_code == 200


async def test_https_sign_in_flow_cookies_have_host_prefix(make_client, monkeypatch):
    """The Authentik state cookie is __Host- with Path=/ on https too."""
    monkeypatch.setattr(get_settings(), "cookie_secure", True)
    monkeypatch.setattr(get_settings(), "public_url", LAN_HTTPS)
    c = await make_client(LAN_HTTPS)
    r = await c.get("/auth/login")
    assert r.status_code == 303, r.text
    cookie = next(line for line in _set_cookie(r).splitlines() if line.startswith("__Host-vaultx_oidc="))
    assert "Secure" in cookie and "Path=/" in cookie and "Domain" not in cookie
