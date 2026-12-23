"""Hourly clean-up of rows that nobody needs any more, so the database and its backups do not keep growing.

Off until an administrator sets a period: an update never removes anything by itself. ``VAULTX_CLEANUP_DAYS``
is for :data:`RULES` and Sends past their deletion date, ``VAULTX_VAULT_DELETED_VERSIONS_DAYS`` for the
versions of permanently deleted vault items; each works without the other.

Small transactions of at most :data:`BATCH` rows that skip what someone else is using: the round never holds
up a user, and several nodes can run it side by side. Some of these tables are also cleaned up when a user
comes back; this round covers who does not.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import ColumnElement, and_, delete, exists, func, or_, select, tuple_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.core.config import Settings
from app.core.db import get_sessionmaker
from app.models import (
    AccessRequest,
    LinkUploadPart,
    NpmChange,
    NtfyState,
    UserSession,
    VaultAttachment,
    VaultAuthRequest,
    VaultCipher,
    VaultCipherVersion,
    VaultDevice,
    VaultFillEvent,
)
from app.services import attachments, fill_events, job_runs, link_files, vault_auth_requests
from app.services.vault_sends import SendService

log = logging.getLogger(__name__)

EVERY = 3600
BATCH = 500
MAX_BATCHES = 200  # per table and round; the rest follows an hour later

# Protecting and publishing a host stays for good: app monitoring and "Undo" read it. So does everything
# that has to be put back by hand (rollback_failed).
NPM_ACTIONS = ("create", "update", "delete", "enable", "disable", "renew", "upload")
NPM_WITHOUT_EFFECT = ("refused", "interrupted", "rolled_back")


@dataclass(frozen=True, slots=True)
class Rule:
    model: Any
    key: Sequence[Any]
    old: Callable[[datetime, datetime], ColumnElement[bool]]
    """Which rows go, from the time now and the limit (now minus the period). What only has a use for hours or
    days (a sign-in request, an unfinished upload) keeps its own fixed time."""


RULES: tuple[Rule, ...] = (
    Rule(
        UserSession,
        (UserSession.id,),
        lambda now, limit: or_(UserSession.expires_at < limit, UserSession.revoked_at < limit),
    ),
    Rule(
        AccessRequest,
        (AccessRequest.id,),
        lambda now, limit: and_(
            AccessRequest.status.in_(("denied", "expired", "revoked")),
            func.coalesce(AccessRequest.ended_at, AccessRequest.decided_at, AccessRequest.created_at) < limit,
        ),
    ),
    Rule(
        NpmChange,
        (NpmChange.id,),
        lambda now, limit: and_(
            NpmChange.created_at < limit,
            or_(
                NpmChange.status.in_(NPM_WITHOUT_EFFECT),
                and_(NpmChange.status == "applied", NpmChange.action.in_(NPM_ACTIONS)),
            ),
        ),
    ),
    Rule(
        NtfyState,
        (NtfyState.key,),
        lambda now, limit: and_(NtfyState.open.is_(False), NtfyState.updated_at < limit),
    ),
    Rule(VaultDevice, (VaultDevice.id,), lambda now, limit: VaultDevice.revoked_at < limit),
    Rule(
        VaultAuthRequest,
        (VaultAuthRequest.id,),
        lambda now, limit: VaultAuthRequest.created_at < now - vault_auth_requests.KEEP,
    ),
    Rule(
        VaultFillEvent,
        (VaultFillEvent.id,),
        lambda now, limit: VaultFillEvent.occurred_at < now - timedelta(days=fill_events.KEEP_DAYS),
    ),
    Rule(
        VaultAttachment,
        (VaultAttachment.id,),
        lambda now, limit: and_(
            VaultAttachment.uploaded_at.is_(None),
            VaultAttachment.created_at < now - timedelta(hours=attachments.PENDING_HOURS),
        ),
    ),
    Rule(
        LinkUploadPart,
        (LinkUploadPart.user_id, LinkUploadPart.upload_id, LinkUploadPart.idx),
        lambda now, limit: LinkUploadPart.created_at < now - link_files.STALE_AFTER,
    ),
)


def _deleted_versions() -> Rule:
    """Kept versions of items that no longer exist. The period counts from the newest version, made when the
    item was deleted: the whole history goes at once."""
    newer = aliased(VaultCipherVersion)

    def old(now: datetime, limit: datetime) -> ColumnElement[bool]:
        return and_(
            VaultCipherVersion.replaced_at < limit,
            ~exists().where(VaultCipher.id == VaultCipherVersion.cipher_id),
            ~exists().where(newer.cipher_id == VaultCipherVersion.cipher_id, newer.replaced_at >= limit),
        )

    return Rule(VaultCipherVersion, (VaultCipherVersion.id,), old)


async def _clean(db: AsyncSession, rule: Rule, now: datetime, days: int) -> int:
    removed = 0
    old = rule.old(now, now - timedelta(days=days))
    batch = select(*rule.key).where(old).limit(BATCH).with_for_update(skip_locked=True, of=rule.model)
    for _unused in range(MAX_BATCHES):
        keys = [tuple(row) for row in await db.execute(batch)]
        if keys:
            await db.execute(
                delete(rule.model)
                .where(tuple_(*rule.key).in_(keys))
                .execution_options(synchronize_session=False)
            )
        await db.commit()
        removed += len(keys)
        if len(keys) < BATCH:
            break
    return removed


async def clean_up(db: AsyncSession, settings: Settings, now: datetime | None = None) -> dict[str, int]:
    """One round. Returns the number of removed rows per table."""
    now = now or datetime.now(UTC)
    done: dict[str, int] = {}
    if (days := settings.cleanup_days) > 0:
        done["vault_sends"] = await SendService(db, settings).purge()
        await db.commit()
        for rule in RULES:
            done[rule.model.__tablename__] = await _clean(db, rule, now, days)
    if (days := settings.vault_deleted_versions_days) > 0:
        rule = _deleted_versions()
        done[rule.model.__tablename__] = await _clean(db, rule, now, days)
    return {table: n for table, n in done.items() if n}


async def run_scheduler(settings: Settings) -> None:
    await asyncio.sleep(300)  # let the app start first
    while True:
        try:
            async with job_runs.track("opruimen"):
                async with get_sessionmaker()() as db:
                    done = await clean_up(db, settings)
                if done:
                    log.info("Clean-up: %s", ", ".join(f"{t} {n}" for t, n in done.items()))
        except Exception:
            log.exception("Clean-up: round failed")
        await asyncio.sleep(EVERY)


def start_scheduler(settings: Settings) -> asyncio.Task | None:
    if job_runs.BY_KEY["opruimen"].period(settings) is None:
        return None
    return asyncio.create_task(run_scheduler(settings), name="cleanup")


async def stop_scheduler(task: asyncio.Task | None) -> None:
    if task is None:
        return
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task
