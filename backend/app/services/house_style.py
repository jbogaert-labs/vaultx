"""Huisstijl: accentkleur, achtergrond en logo van deze installatie (Instellingen > Huisstijl).

Enkel een instantiebeheerder wijzigt ze; lezen kan iedereen, ook zonder aan te melden, want de
loginpagina toont ze. Het type van een afbeelding komt uit haar eerste bytes, nooit uit de naam of de
kop van het verzoek: PNG, JPEG of WebP. SVG wordt geweigerd, want daar kan script in zitten."""

from __future__ import annotations

import hashlib
from typing import Any, Literal

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import ConflictError, InvalidOperationError, PermissionDeniedError
from app.core.i18n import _
from app.models import HouseStyle, HouseStyleImage
from app.models.base import utcnow
from app.services.audit import AuditService
from app.services.principal import Principal

Kind = Literal["logo", "background"]
MAX_BYTES: dict[str, int] = {"logo": 1024 * 1024, "background": 5 * 1024 * 1024}
# Een stuk van een upload blijft onder de 1 MB die nginx standaard toelaat.
CHUNK_MAX = 1000 * 1000


def image_type(head: bytes) -> str | None:
    """PNG, JPEG of WebP aan de eerste bytes, anders None."""
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "image/webp"
    return None


async def public_style(db: AsyncSession) -> dict[str, Any]:
    """Wat elke bezoeker mag weten. Geen huisstijl = overal leeg."""
    row = await db.get(HouseStyle, 1)
    rows = (await db.execute(select(HouseStyleImage.kind, HouseStyleImage.sha256))).all()
    urls = {kind: f"/api/v1/house-style/{kind}?v={sha[:16]}" for kind, sha in rows if sha}
    return {
        "accent": row.accent if row else None,
        "background_on": row.background_on if row else True,
        "background": urls.get("background"),
        "logo": urls.get("logo"),
    }


class HouseStyleService:
    def __init__(self, db: AsyncSession, p: Principal) -> None:
        if not p.is_admin:
            raise PermissionDeniedError(_("Only an instance administrator changes the house style"))
        self.db = db
        self.p = p

    async def _save(self, values: dict[str, Any]) -> None:
        values = {**values, "updated_at": utcnow(), "updated_by_user_id": self.p.user.id}
        stmt = insert(HouseStyle).values(id=1, **values)
        await self.db.execute(stmt.on_conflict_do_update(index_elements=["id"], set_=values))

    async def _done(self, action: str, details: dict[str, Any]) -> None:
        await AuditService(self.db).record(action, self.p.actor, target_type="house_style", details=details)
        await self.db.commit()
        self.db.expire_all()

    async def update(self, values: dict[str, Any]) -> None:
        if values.get("accent"):
            values["accent"] = values["accent"].lower()
        if values:
            await self._save(values)
            await self._done("house_style.update", values)

    async def upload(self, kind: Kind, chunk: bytes, offset: int, total: int) -> bool:
        """Eén stuk van een afbeelding; True als ze volledig is en vanaf nu geldt."""
        limit = MAX_BYTES[kind]
        if total > limit:
            raise InvalidOperationError(
                _("The image is too large: at most {size} MB.", size=limit // (1024 * 1024))
            )
        if not chunk or offset + len(chunk) > total:
            raise InvalidOperationError(_("The upload is incomplete. Try again."))
        media_type = image_type(chunk) if offset == 0 else None
        if offset == 0 and media_type is None:
            raise InvalidOperationError(_("Only a PNG, JPEG or WebP image is possible."))
        await self.db.execute(insert(HouseStyleImage).values(kind=kind).on_conflict_do_nothing())
        # Twee uploads tegelijk: het rijslot houdt de stukken uit elkaar, de plaats verraadt een mengeling.
        row = await self.db.scalar(
            select(HouseStyleImage).where(HouseStyleImage.kind == kind).with_for_update()
        )
        assert row is not None
        before = b"" if offset == 0 else (await self.db.scalar(self._pending(kind)) or b"")
        if len(before) != offset:
            raise ConflictError(_("The upload is incomplete. Try again."))
        data = before + chunk
        if len(data) < total:
            row.pending = data
            await self.db.commit()
            return False
        row.data, row.pending = data, None
        row.media_type, row.sha256 = image_type(data), hashlib.sha256(data).hexdigest()
        row.updated_at, row.updated_by_user_id = utcnow(), self.p.user.id
        await self._done(
            "house_style.upload", {"kind": kind, "media_type": row.media_type, "size": len(data)}
        )
        return True

    @staticmethod
    def _pending(kind: str):  # type: ignore[no-untyped-def]
        return select(HouseStyleImage.pending).where(HouseStyleImage.kind == kind)

    async def remove(self, kind: Kind) -> None:
        await self.db.execute(delete(HouseStyleImage).where(HouseStyleImage.kind == kind))
        await self._done("house_style.remove", {"kind": kind})
