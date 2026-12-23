"""House style: accent colour, background and logo. Reading needs no login (the login page shows it)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import CurrentPrincipal, DbSession
from app.core.errors import InvalidOperationError, NotFoundError
from app.core.i18n import _
from app.models import HouseStyleImage
from app.services.house_style import CHUNK_MAX, HouseStyleService, Kind, public_style

router = APIRouter(prefix="/house-style", tags=["house-style"])


class HouseStyleOut(BaseModel):
    accent: str | None = Field(None, description="#rrggbb, or null = the standard colour")
    background_on: bool = Field(True, description="Off = the image is kept but not shown")
    background: str | None = Field(None, description="Address of the background, or null")
    logo: str | None = Field(None, description="Address of the logo, or null = the standard logo")


class HouseStyleIn(BaseModel):
    accent: str | None = Field(None, pattern=r"^#[0-9a-fA-F]{6}$", description="null = the standard colour")
    background_on: bool = True


@router.get("", response_model=HouseStyleOut, summary="House style (no login needed)")
async def get_house_style(db: DbSession, response: Response) -> dict[str, Any]:
    response.headers["Cache-Control"] = "no-cache"
    return await public_style(db)


@router.put("", response_model=HouseStyleOut, summary="Change the colour or switch the background")
async def put_house_style(body: HouseStyleIn, p: CurrentPrincipal, db: DbSession) -> dict[str, Any]:
    await HouseStyleService(db, p).update(body.model_dump(exclude_unset=True))
    return await public_style(db)


@router.get("/{kind}", summary="The logo or the background (no login needed)")
async def get_image(kind: Kind, db: DbSession) -> Response:
    row = (
        await db.execute(
            select(HouseStyleImage.media_type, HouseStyleImage.data).where(HouseStyleImage.kind == kind)
        )
    ).one_or_none()
    if row is None or row.data is None:
        raise NotFoundError(_("No image set"))
    return Response(
        content=row.data,
        media_type=row.media_type,
        headers={
            # Het adres bevat de vingerafdruk van de inhoud: een nieuwe afbeelding krijgt een nieuw adres.
            "Cache-Control": "public, max-age=604800",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'",
        },
    )


@router.put("/{kind}", response_model=HouseStyleOut, summary="Upload a logo or background, in parts")
async def put_image(
    kind: Kind,
    request: Request,
    p: CurrentPrincipal,
    db: DbSession,
    offset: int = Query(0, ge=0, description="Where this part starts"),
    total: int = Query(..., ge=1, description="Size of the whole image in bytes"),
) -> dict[str, Any]:
    svc = HouseStyleService(db, p)
    chunk = bytearray()
    async for part in request.stream():
        chunk += part
        if len(chunk) > CHUNK_MAX:
            raise InvalidOperationError(_("Send the image in parts of at most 1 MB."))
    await svc.upload(kind, bytes(chunk), offset, total)
    return await public_style(db)


@router.delete("/{kind}", response_model=HouseStyleOut, summary="Back to the standard logo or background")
async def delete_image(kind: Kind, p: CurrentPrincipal, db: DbSession) -> dict[str, Any]:
    await HouseStyleService(db, p).remove(kind)
    return await public_style(db)
