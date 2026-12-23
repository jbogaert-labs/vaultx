"""The nightly backup reports itself (docs/backup.md): was a dump made, and could it be restored?

``deploy/debian/backup.sh`` and ``verify-backup`` tell the outcome with
``python -m app.cli backup-report``. It goes into the audit log, to ntfy (Vault-X without ClusterForge) and
into *System status* (check ``back-up``). A backup that another tool makes does not report itself: then
Vault-X only says that it knows of none.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any, Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.i18n import _
from app.models import AuditLog
from app.services import ntfy
from app.services.audit import AuditService
from app.services.principal import Actor

Kind = Literal["backup", "verify"]
Result = Literal["ok", "failed", "skipped"]
RESULTS: tuple[Result, ...] = ("ok", "failed", "skipped")
RUN = "backup.run"
VERIFY = "backup.verify"
MAX_AGE = timedelta(hours=48)  # a night may be missed, two may not
RUN_KEY = "backup:run"


async def record(db: AsyncSession, kind: Kind, result: Result, *, node: str, file: str | None = None) -> None:
    """Into the audit log; the caller notifies with :func:`notify_run`."""
    details = {"result": result, "node": node[:120], **({"file": file[:200]} if file else {})}
    outcome = "failure" if result == "failed" else "success"
    actor = Actor.system("backup")
    if kind == "backup":
        await AuditService(db).record(RUN, actor, outcome=outcome, target_type="backup", details=details)
    else:
        await AuditService(db).record(VERIFY, actor, outcome=outcome, target_type="backup", details=details)
    await db.commit()


async def notify_run(settings: Settings, result: Result, node: str) -> None:
    """A failed nightly dump is a problem in ntfy until one succeeds. With ClusterForge that is its task."""
    if not ntfy.infra_on(settings):
        await ntfy.resolved(settings, RUN_KEY, _(ntfy.HANDOVER))
    elif result == "failed":
        await ntfy.problem(
            settings,
            RUN_KEY,
            _("Nightly backup failed"),
            _(
                "No backup of Vault-X was made on {node}. The reason is in the log of that node "
                "(journalctl -u vaultx-backup).",
                node=node,
            ),
            priority=ntfy.DEGRADED,
            tags=("floppy_disk", "warning"),
            click="/",
        )
    elif result == "ok":
        await ntfy.resolved(settings, RUN_KEY, _("The nightly backup works again."))


async def _last(db: AsyncSession, action: str, result: str | None = None) -> AuditLog | None:
    stmt = select(AuditLog).where(AuditLog.action == action, AuditLog.organization_id.is_(None))
    if result:
        stmt = stmt.where(AuditLog.details["result"].astext == result)
    return await db.scalar(stmt.order_by(AuditLog.id.desc()).limit(1))


async def findings(db: AsyncSession, now: datetime | None = None) -> list[Any]:
    """For doctor and *System status*. Never an error: the node itself works."""
    from app.services.doctor import INFO, OK, WARN, Finding

    name = "back-up"
    now = now or datetime.now(UTC)

    def when(row: AuditLog) -> str:
        at = row.occurred_at.astimezone(UTC).strftime("%d/%m/%Y %H:%M UTC")
        node = (row.details or {}).get("node")
        return f"{at} ({node})" if node else at

    last, good = await _last(db, RUN), await _last(db, RUN, "ok")
    out = []
    if last is None:
        out.append(
            Finding(
                name,
                INFO,
                _(
                    "No backup has reported itself. Does ClusterForge or another tool make it, then look "
                    "there; otherwise set it up (docs/backup.md)"
                ),
            )
        )
    else:
        done = _("last successful backup {when}", when=when(good)) if good else _("never a successful backup")
        if last.outcome == "failure":
            out.append(
                Finding(name, WARN, _("The last backup failed, {when}; {done}", when=when(last), done=done))
            )
        elif good is None or now - good.occurred_at > MAX_AGE:
            out.append(Finding(name, WARN, _("No backup in the last two days; {done}", done=done)))
        else:
            out.append(Finding(name, OK, _("Last successful backup {when}", when=when(good))))
    check = await _last(db, VERIFY)
    if check is None:
        if last is not None:
            text = _("Never checked whether the backup can be restored (vaultx-verify-backup.timer)")
            out.append(Finding(name, INFO, text))
    elif check.outcome == "failure":
        out.append(
            Finding(name, WARN, _("The last check could not restore the backup, {when}", when=when(check)))
        )
    elif (check.details or {}).get("result") == "skipped":
        text = _(
            "The check of the backup was skipped, {when}: it is encrypted and the key is not on this "
            "server. Check one yourself now and then (docs/backup.md)",
            when=when(check),
        )
        out.append(Finding(name, INFO, text))
    else:
        out.append(Finding(name, OK, _("Last checked and restorable {when}", when=when(check))))
    return out


async def bump_revisions(db: AsyncSession) -> int:
    """After a restore the revision of every vault is older than what the apps already saw, and they only
    fetch something newer. Give all vaults and shared vaults the current time. Returns the number of
    vaults."""
    from sqlalchemy import update

    from app.models import VaultAccount, VaultOrg

    now = datetime.now(UTC)
    await db.execute(update(VaultOrg).values(revision_date=now))
    done = await db.execute(update(VaultAccount).values(revision_date=now).returning(VaultAccount.user_id))
    vaults = len(done.all())
    await AuditService(db).record(
        "vault.resync", Actor.system("cli"), target_type="vault", details={"vaults": vaults}
    )
    await db.commit()
    return vaults
