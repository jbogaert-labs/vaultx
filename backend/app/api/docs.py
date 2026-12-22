"""The API documentation (OpenAPI schema, Swagger UI, ReDoc), for instance administrators only.

Security review VX-04: the framework's default docs pages are public and load their scripts from a CDN
on the vault's own origin. Now the schema needs a signed-in administrator, and the two pages are off
unless ``VAULTX_API_DOCS=true``; when on, they get a Content-Security-Policy that allows only that CDN.
"""

from __future__ import annotations

from fastapi import APIRouter, Request
from fastapi.openapi.docs import get_redoc_html, get_swagger_ui_html
from fastapi.responses import HTMLResponse, JSONResponse

from app.api.deps import CurrentPrincipal, SettingsDep
from app.core.errors import NotFoundError, PermissionDeniedError
from app.core.i18n import _

router = APIRouter(prefix="/api", include_in_schema=False)

CDN = "https://cdn.jsdelivr.net"
DOCS_CSP = (
    f"default-src 'none'; script-src 'unsafe-inline' {CDN}; style-src 'unsafe-inline' {CDN} "
    "https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: "
    f"{CDN} https://fastapi.tiangolo.com; connect-src 'self'; worker-src blob:; frame-ancestors 'none'; "
    "base-uri 'none'; form-action 'none'"
)


def _admin(p) -> None:
    if not p.is_admin:
        raise PermissionDeniedError(_("Only an instance administrator can read the API documentation"))


@router.get("/openapi.json")
async def openapi(request: Request, p: CurrentPrincipal) -> JSONResponse:
    _admin(p)
    return JSONResponse(request.app.openapi())


def _page(enabled: bool, p, html: HTMLResponse) -> HTMLResponse:
    if not enabled:
        raise NotFoundError(_("The API documentation is off (VAULTX_API_DOCS)"))
    _admin(p)
    html.headers["Content-Security-Policy"] = DOCS_CSP
    html.headers["Cache-Control"] = "no-store"
    return html


@router.get("/docs")
async def swagger(p: CurrentPrincipal, settings: SettingsDep) -> HTMLResponse:
    return _page(
        settings.api_docs, p, get_swagger_ui_html(openapi_url="/api/openapi.json", title="Vault-X API")
    )


@router.get("/redoc")
async def redoc(p: CurrentPrincipal, settings: SettingsDep) -> HTMLResponse:
    return _page(settings.api_docs, p, get_redoc_html(openapi_url="/api/openapi.json", title="Vault-X API"))
