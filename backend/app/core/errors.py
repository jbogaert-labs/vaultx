"""Domeinfouten. Services gooien deze; de API vertaalt ze naar HTTP-statussen."""

import json

from fastapi import FastAPI, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError

from app.core.i18n import _


class VaultXError(Exception):
    status_code = 400
    code = "bad_request"

    def __init__(self, message: str | None = None) -> None:
        # A text can be a constant marked with N_() (English): translate it here, in the request's language.
        # A text that is already translated stays as it is.
        message = _(message) if message else self.code
        super().__init__(message)
        self.message = message


class NotFoundError(VaultXError):
    status_code = 404
    code = "not_found"


class ConflictError(VaultXError):
    status_code = 409
    code = "conflict"


class PermissionDeniedError(VaultXError):
    status_code = 403
    code = "forbidden"


class AuthenticationError(VaultXError):
    status_code = 401
    code = "unauthenticated"


class TooManyAttemptsError(VaultXError):
    status_code = 429
    code = "too_many_attempts"

    def __init__(self, message: str | None = None, retry_after: int | None = None) -> None:
        super().__init__(message)
        self.retry_after = retry_after


class InvalidOperationError(VaultXError):
    status_code = 422
    code = "invalid_operation"


class UpstreamError(VaultXError):
    """Een externe dienst (bv. Nginx Proxy Manager) faalde of weigerde."""

    status_code = 502
    code = "upstream_error"


# Backlog 262: de Linkwarden-API van VaultX antwoordt bij een fout zoals Linkwarden ({"response": tekst});
# de Linkwarden-extensie toont die tekst.
LINKWARDEN_PATH = "/api/linkwarden/"


NUL_TEXT = "PostgreSQL text fields cannot contain NUL"


def is_nul_text_error(exc: BaseException) -> bool:
    """PostgreSQL refuses a NUL character (\\u0000) in a text value. A client can send one in any
    field or query parameter; that is a bad request, not a server error."""
    return isinstance(exc, DBAPIError) and NUL_TEXT in str(exc.orig)


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(DBAPIError)
    async def _handle_db(request: Request, exc: DBAPIError) -> JSONResponse:
        if not is_nul_text_error(exc):
            raise exc
        error = InvalidOperationError(_("Text may not contain a NUL character (\\u0000)"))
        error.status_code = 400
        error.code = "bad_request"
        return await _handle(request, error)

    @app.exception_handler(UnicodeEncodeError)
    async def _handle_surrogate(request: Request, exc: UnicodeEncodeError) -> JSONResponse:
        # Half of a surrogate pair (U+D800..U+DFFF) in a JSON text: no storage or hash accepts it.
        return await _handle(request, InvalidOperationError(_("Text contains an invalid character")))

    @app.exception_handler(RequestValidationError)
    async def _handle_validation(request: Request, exc: RequestValidationError) -> Response:
        # The standard answer repeats what was sent; with half a surrogate pair in it that cannot be
        # written as UTF-8. Escaped as ASCII it can.
        body = json.dumps({"detail": jsonable_encoder(exc.errors())})
        return Response(body, status_code=422, media_type="application/json")

    @app.exception_handler(VaultXError)
    async def _handle(request: Request, exc: VaultXError) -> JSONResponse:
        headers = {"WWW-Authenticate": "Bearer"} if exc.status_code == 401 else {}
        if request.url.path.startswith(LINKWARDEN_PATH):
            return JSONResponse(
                status_code=exc.status_code,
                content={"response": exc.message, "error": exc.code},
                headers=headers or None,
            )
        content: dict[str, object] = {"error": exc.code, "detail": exc.message}
        extra = getattr(exc, "extra", None)
        if isinstance(extra, dict):
            content.update({k: v for k, v in extra.items() if k not in content})
        retry = getattr(exc, "retry_after", None)
        if retry is not None:
            headers["Retry-After"] = str(retry)
            content["retry_after"] = retry
        return JSONResponse(
            status_code=exc.status_code,
            content=content,
            headers=headers or None,
        )
