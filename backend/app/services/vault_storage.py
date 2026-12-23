"""Hoeveel opslag bijlagen en bestanden innemen (VAULTX_VAULT_ATTACHMENT_STORAGE_MB)."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import VaultAttachment, VaultSend


async def storage_used(db: AsyncSession, user_id: UUID) -> int:
    """Bijlagen in de eigen kluis en bestanden via Send samen: één grens voor allebei."""
    attachments = select(func.coalesce(func.sum(VaultAttachment.size), 0)).where(
        VaultAttachment.user_id == user_id
    )
    sends = select(func.coalesce(func.sum(VaultSend.file_size), 0)).where(VaultSend.user_id == user_id)
    return int(await db.scalar(attachments) or 0) + int(await db.scalar(sends) or 0)


async def org_storage_used(db: AsyncSession, organization_id: UUID) -> int:
    total = select(func.coalesce(func.sum(VaultAttachment.size), 0)).where(
        VaultAttachment.organization_id == organization_id
    )
    return int(await db.scalar(total) or 0)
