"""Favorite apps on My apps (plugin apps-favorieten): the applications a user keeps at the top.

A favorite is a personal choice and holds nothing secret: no audit entry. Only an application of an
organization the user belongs to can be a favorite, and a favorite of an organization the user left is no
longer listed.
"""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import NotFoundError
from app.core.i18n import _
from app.models import AppFavorite, Application
from app.services.principal import Principal


class AppFavoriteService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def list(self, p: Principal) -> list[UUID]:
        """The user's favorites, the oldest first."""
        if not p.org_roles:
            return []
        rows = await self.db.scalars(
            select(AppFavorite.application_id)
            .join(Application, Application.id == AppFavorite.application_id)
            .where(AppFavorite.user_id == p.user.id, Application.organization_id.in_(list(p.org_roles)))
            .order_by(AppFavorite.created_at, AppFavorite.application_id)
        )
        return list(rows.all())

    async def add(self, p: Principal, application_id: UUID) -> None:
        app = await self.db.get(Application, application_id)
        if app is None or app.organization_id not in p.org_roles:
            raise NotFoundError(_("Application not found"))
        # Twice the same favorite (two tabs) is not an error.
        await self.db.execute(
            insert(AppFavorite)
            .values(user_id=p.user.id, application_id=application_id)
            .on_conflict_do_nothing()
        )
        await self.db.commit()

    async def remove(self, p: Principal, application_id: UUID) -> None:
        await self.db.execute(
            delete(AppFavorite).where(
                AppFavorite.user_id == p.user.id, AppFavorite.application_id == application_id
            )
        )
        await self.db.commit()
