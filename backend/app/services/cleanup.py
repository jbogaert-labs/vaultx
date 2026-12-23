"""Hourly clean-up of rows that nobody needs any more, so the database and its backups do not keep growing.

Every table has its own period (:data:`RULES`). Small transactions of at most :data:`BATCH` rows that skip
what someone else is using: the round never holds up a user, and several nodes can run it side by side.
Some of these tables are also cleaned up when a user comes back; this round covers who does not.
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

SESSION_DAYS = 30
DEVICE_DAYS = 180
NTFY_DAYS = 90
REQUEST_DAYS = 365
NPM_DAYS = 365
# Protecting and publishing a host stays for good: app monitoring and "Undo" read it. So does everything
# that has to be put back by hand (rollback_failed).
NPM_ACTIONS = ("create", "update", "delete", "enable", "disable", "renew", "upload")
NPM_WITHOUT_EFFECT = ("refused", "interrupted", "rolled_back")


@dataclass(frozen=True, slots=True)
class Rule:
    model: Any
    key: Sequence[Any]
    old: Callable[[datetime], ColumnElement[bool]]


def _before(now: datetime, **period: int) -> datetime:
    return now - timedelta(**period)


RULES: tuple[Rule, ...] = (
    Rule(
        UserSession,
        (UserSession.id,),
        lambda now: or_(
            UserSession.expires_at < _before(now, days=SESSION_DAYS),
            UserSession.revoked_at < _before(now, days=SESSION_DAYS),
        ),
    ),
    Rule(
        AccessRequest,
        (AccessRequest.id,),
        lambda now: and_(
            AccessRequest.status.in_(("denied", "expired", "revoked")),
            func.coalesce(AccessRequest.ended_at, AccessRequest.decided_at, AccessRequest.created_at)
            < _before(now, days=REQUEST_DAYS),
        ),
    ),
    Rule(
        NpmChange,
        (NpmChange.id,),
        lambda now: and_(
            NpmChange.created_at < _before(now, days=NPM_DAYS),
            or_(
                NpmChange.status.in_(NPM_WITHOUT_EFFECT),
                and_(NpmChange.status == "applied", NpmChange.action.in_(NPM_ACTIONS)),
            ),
        ),
    ),
    Rule(
        NtfyState,
        (NtfyState.key,),
        lambda now: and_(NtfyState.open.is_(False), NtfyState.updated_at < _before(now, days=NTFY_DAYS)),
    ),
    Rule(VaultDevice, (VaultDevice.id,), lambda now: VaultDevice.revoked_at < _before(now, days=DEVICE_DAYS)),
    Rule(
        VaultAuthRequest,
        (VaultAuthRequest.id,),
        lambda now: VaultAuthRequest.created_at < now - vault_auth_requests.KEEP,
    ),
    Rule(
        VaultFillEvent,
        (VaultFillEvent.id,),
        lambda now: VaultFillEvent.occurred_at < _before(now, days=fill_events.KEEP_DAYS),
    ),
    Rule(
        VaultAttachment,
        (VaultAttachment.id,),
        lambda now: and_(
            VaultAttachment.uploaded_at.is_(None),
            VaultAttachment.created_at < _before(now, hours=attachments.PENDING_HOURS),
        ),
    ),
    Rule(
        LinkUploadPart,
        (LinkUploadPart.user_id, LinkUploadPart.upload_id, LinkUploadPart.idx),
        lambda now: LinkUploadPart.created_at < now - link_files.STALE_AFTER,
    ),
)


def _deleted_versions(days: int) -> Rule:
    """Kept versions of items that no longer exist. The period counts from the newest version, made when the
    item was deleted: the whole history goes at once."""
    newer = aliased(VaultCipherVersion)

    def old(now: datetime) -> ColumnElement[bool]:
        limit = _before(now, days=days)
        return and_(
            VaultCipherVersion.replaced_at < limit,
            ~exists().where(VaultCipher.id == VaultCipherVersion.cipher_id),
            ~exists().where(newer.cipher_id == VaultCipherVersion.cipher_id, newer.replaced_at >= limit),
        )

    return Rule(VaultCipherVersion, (VaultCipherVersion.id,), old)


async def _clean(db: AsyncSession, rule: Rule, now: datetime) -> int:
    removed = 0
    batch = (
        select(*rule.key).where(rule.old(now)).limit(BATCH).with_for_update(skip_locked=True, of=rule.model)
    )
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
    done = {"vault_sends": await SendService(db, settings).purge()}
    await db.commit()
    rules = list(RULES)
    if settings.vault_deleted_versions_days > 0:
        rules.append(_deleted_versions(settings.vault_deleted_versions_days))
    for rule in rules:
        done[rule.model.__tablename__] = await _clean(db, rule, now)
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


def start_scheduler(settings: Settings) -> asyncio.Task:
    return asyncio.create_task(run_scheduler(settings), name="cleanup")


async def stop_scheduler(task: asyncio.Task) -> None:
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task
