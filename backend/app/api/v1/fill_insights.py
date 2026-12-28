"""Inzicht in Vault-X Invuller op Mijn kluis: wat de extensie de laatste 30 dagen invulde."""

from datetime import datetime

from fastapi import APIRouter, Response
from pydantic import BaseModel

from app.api.deps import CurrentPrincipal, DbSession
from app.services.fill_events import FillEventService

router = APIRouter(prefix="/vault/fill-insights", tags=["vault"])


class FillItem(BaseModel):
    item_id: str
    host: str
    fills: int
    failures: int
    last_fill_at: datetime | None
    last_failure_at: datetime | None
    # Aangemeld met een passkey uit dit item (plugin passkeys).
    passkeys: int = 0
    last_passkey_at: datetime | None = None


class FillInsights(BaseModel):
    days: int
    fills: int
    failures: int
    passkeys: int = 0
    items: list[FillItem]


@router.get("", response_model=FillInsights, summary="Filled-in items, failed logins and passkeys (30 days)")
async def fill_insights(p: CurrentPrincipal, db: DbSession, response: Response) -> FillInsights:
    response.headers["Cache-Control"] = "no-store"
    return FillInsights(**await FillEventService(db).summary(p.user.id))


class Forgotten(BaseModel):
    deleted: int


@router.delete("", response_model=Forgotten, summary="Forget everything Vault-X Invuller reported for you")
async def forget_fill_insights(p: CurrentPrincipal, db: DbSession) -> Forgotten:
    """The reports of all your browsers. A browser that still has insights on reports again from then on."""
    return Forgotten(deleted=await FillEventService(db).forget(p.user.id))
