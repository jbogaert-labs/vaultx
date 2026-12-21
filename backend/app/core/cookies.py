"""Name of the session cookie (security review VX-16).

On https the session cookie is called ``__Host-<name>``. Browsers only accept a cookie with that
prefix when it is ``Secure``, has ``Path=/`` and no ``Domain``, so a sibling subdomain or an http
page on the same host can't plant or overwrite it (cookie tossing, session fixation). Plain http
(the LAN address without TLS) keeps the plain name, because there the cookie can't be ``Secure``.
"""

from __future__ import annotations

from starlette.requests import HTTPConnection

from app.core.config import Settings

HOST_PREFIX = "__Host-"


def session_cookie_name(conn: HTTPConnection, settings: Settings) -> str:
    if settings.cookie_secure and conn.url.scheme in ("https", "wss"):
        return HOST_PREFIX + settings.session_cookie_name
    return settings.session_cookie_name


def session_token(conn: HTTPConnection, settings: Settings) -> str | None:
    """The session token of this request. On https only the ``__Host-`` cookie counts: a plain
    cookie there could come from a sibling origin."""
    return conn.cookies.get(session_cookie_name(conn, settings))
