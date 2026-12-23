"""A large request body is only read for somebody who is signed in.

FastAPI reads and parses the body before it runs the dependencies that check the sign-in. For a small
request that does not matter. The paths where nginx allows large uploads (attachments, files, imports)
all need a sign-in, so for a body above ``LARGE_BODY`` the sign-in comes first. The route still does
its own complete check afterwards; this only decides whether the body is worth reading.
"""

from __future__ import annotations

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.config import get_settings
from app.core.db import get_sessionmaker
from app.core.errors import LINKWARDEN_PATH, AuthenticationError, VaultXError

# Without a sign-in no route takes more than this (also the limit of nginx for all other paths).
LARGE_BODY = 1024 * 1024
OWN_API = ("/api/v1/", "/api/vaultx/")


async def _check_sign_in(scope: Scope) -> None:
    """Raises the error of the sign-in itself (expired, revoked, not logged in)."""
    # Imported here: these modules import app.core themselves.
    from app.api.deps import current_principal, get_oidc, request_meta
    from app.api.linkwarden import key_principal
    from app.services.vault_auth import VaultAuthError, VaultAuthService

    request = Request(scope)  # without receive: nothing here can read the body
    settings, meta = get_settings(), request_meta(request)
    async with get_sessionmaker()() as db:
        if request.url.path.startswith(LINKWARDEN_PATH):
            await key_principal(request, db, meta)
            return
        authz = request.headers.get("authorization", "")
        if authz.lower().startswith("bearer "):
            try:
                await VaultAuthService(db, settings).authenticate(authz[7:].strip(), meta)
                return
            except VaultAuthError as exc:
                if not request.url.path.startswith(OWN_API):
                    raise AuthenticationError(str(exc)) from exc
        await current_principal(request, db, settings, get_oidc(request), meta)


def _refusal(path: str, exc: VaultXError) -> JSONResponse:
    from app.schemas.bitwarden import api_error_json

    if path.startswith(LINKWARDEN_PATH):
        content: dict[str, object] = {"response": exc.message, "error": exc.code}
    elif path.startswith(OWN_API):
        content = {"error": exc.code, "detail": exc.message}
    else:
        content = api_error_json(exc.message)
    # The rest of the body is not read, so this connection cannot take another request.
    headers = {"Connection": "close"}
    if exc.status_code == 401:
        headers["WWW-Authenticate"] = "Bearer"
    return JSONResponse(content, status_code=exc.status_code, headers=headers)


class BodyGateMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        headers = dict(scope["headers"])
        length = headers.get(b"content-length", b"")
        if length.isdigit():
            if int(length) > LARGE_BODY:
                try:
                    await _check_sign_in(scope)
                except VaultXError as exc:
                    await _refusal(scope["path"], exc)(scope, receive, send)
                    return
            await self.app(scope, receive, send)
            return

        # Unknown length (chunked, HTTP/2): check as soon as it turns out to be large.
        seen = 0
        checked = False

        async def counted() -> Message:
            nonlocal seen, checked
            message = await receive()
            seen += len(message.get("body", b""))
            if seen > LARGE_BODY and not checked:
                await _check_sign_in(scope)
                checked = True
            return message

        await self.app(scope, counted, send)
