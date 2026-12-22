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


def flow_cookie_name(conn: HTTPConnection, settings: Settings, base: str) -> str:
    """Short-lived cookies of the Authentik sign-in (state, waiting identity): also ``__Host-`` on
    https, so a sibling origin can't plant a sign-in in this browser."""
    if settings.cookie_secure and conn.url.scheme in ("https", "wss"):
        return HOST_PREFIX + base
    return base


def set_flow_cookie(
    response, conn: HTTPConnection, settings: Settings, base: str, value: str, max_age: int
) -> None:
    name = flow_cookie_name(conn, settings, base)
    response.set_cookie(
        name,
        value,
        max_age=max_age,
        path="/",
        httponly=True,
        secure=name.startswith(HOST_PREFIX),
        samesite="lax",
    )


def flow_cookie(conn: HTTPConnection, settings: Settings, base: str) -> str | None:
    return conn.cookies.get(flow_cookie_name(conn, settings, base))


def drop_flow_cookie(response, base: str) -> None:
    """Remove the cookie under every name and path it may have (also the older ``Path=/auth``)."""
    response.delete_cookie(base, path="/auth")
    response.delete_cookie(base, path="/")
    response.delete_cookie(HOST_PREFIX + base, path="/", secure=True)
