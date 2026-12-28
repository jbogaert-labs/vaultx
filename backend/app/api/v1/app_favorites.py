"""Favorite apps on My apps (plugin apps-favorieten)."""

from uuid import UUID

from fastapi import APIRouter, Response, status
from pydantic import BaseModel

from app.api.deps import CurrentPrincipal, DbSession
from app.services.app_favorites import AppFavoriteService

router = APIRouter(prefix="/me/apps/favorites", tags=["access"])


class AppFavoritesOut(BaseModel):
    application_ids: list[UUID]


@router.get("", response_model=AppFavoritesOut, summary="My favorite apps, the oldest first")
async def my_favorites(p: CurrentPrincipal, db: DbSession) -> AppFavoritesOut:
    return AppFavoritesOut(application_ids=await AppFavoriteService(db).list(p))


@router.put(
    "/{application_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Keep this app at the top of My apps",
)
async def add_favorite(application_id: UUID, p: CurrentPrincipal, db: DbSession) -> Response:
    await AppFavoriteService(db).add(p, application_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/{application_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="No longer a favorite",
)
async def remove_favorite(application_id: UUID, p: CurrentPrincipal, db: DbSession) -> Response:
    await AppFavoriteService(db).remove(p, application_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
