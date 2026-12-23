"""Uitsluitingsteller voor foute pogingen, atomair in SQL.

Vroeger telde VaultX ``failed_logins = failed_logins + 1`` in Python: twee gelijktijdige foute
pogingen lazen allebei dezelfde waarde en telden samen maar één keer. Nu doet één UPDATE het
ophogen, de vergrendeling en het terugzetten op 0, en de ORM krijgt de nieuwe waarden zonder dat
hij ze later nog eens wegschrijft.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import case, literal, or_, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm.attributes import set_committed_value

from app.services.login_attempts import SECOND_STEP, SECOND_STEP_WINDOW


def _second_step_keys(obj: Any) -> list[str]:
    table = type(obj).__table__
    [pk] = table.primary_key.columns
    return [f"{table.name}:{getattr(obj, pk.key)}"]


async def count_failure(
    db: AsyncSession,
    obj: Any,
    *,
    max_failed: int,
    lockout_minutes: int,
    now: datetime | None = None,
    second_step: bool = False,
) -> bool:
    """Eén foute poging erbij voor ``obj`` (User of VaultAccount). True als het nu vergrendeld is.

    ``second_step``: a wrong code, recovery code or key after a right (master) password. Those also count
    apart, because the right password alone puts ``failed_logins`` back to 0 in several places. Only a right
    second step puts that count back to 0, see :func:`second_step_passed`."""
    table = type(obj).__table__
    until = (now or datetime.now(UTC)) + timedelta(minutes=lockout_minutes)
    [pk] = table.primary_key.columns  # users.id, vault_accounts.user_id
    too_many = False
    if second_step:
        await SECOND_STEP.add(db, _second_step_keys(obj))
        too_many = await SECOND_STEP.blocked(db, _second_step_keys(obj), max_failed, SECOND_STEP_WINDOW)
        if too_many:  # locked below; after the lock the count starts again, like failed_logins
            await SECOND_STEP.forget(db, _second_step_keys(obj))
    hit = or_(literal(too_many), table.c.failed_logins + 1 >= max_failed)
    stmt = (
        update(table)
        .where(pk == getattr(obj, pk.key))
        .values(
            failed_logins=case((hit, 0), else_=table.c.failed_logins + 1),
            locked_until=case((hit, until), else_=table.c.locked_until),
        )
        .returning(table.c.failed_logins, table.c.locked_until)
    )
    failed, locked_until = (await db.execute(stmt)).one()
    set_committed_value(obj, "failed_logins", failed)
    set_committed_value(obj, "locked_until", locked_until)
    locked = locked_until == until
    if locked:
        _notify(table.name, getattr(obj, pk.key), max_failed, lockout_minutes)
    return locked


async def second_step_passed(db: AsyncSession, obj: Any) -> None:
    """A right second step for ``obj``, or none left to guess: the wrong ones before it no longer count."""
    await SECOND_STEP.forget(db, _second_step_keys(obj))


def _notify(table: str, pk: Any, max_failed: int, lockout_minutes: int) -> None:
    """ntfy-melding (plugin ntfy) op de achtergrond: zonder wie, enkel wat er gebeurde."""
    from app.core.config import get_settings
    from app.core.i18n import _
    from app.services import ntfy

    vault = table == "vault_accounts"
    ntfy.later(
        get_settings(),
        f"vergrendeld:{table}:{pk}",
        _("Vault locked") if vault else _("Account locked"),
        _(
            "After {failed} failed attempts in a row a vault is locked for {minutes} minutes. Wasn't that "
            "you? Check in the audit log where it came from.",
            failed=max_failed,
            minutes=lockout_minutes,
        )
        if vault
        else _(
            "After {failed} failed attempts in a row a Vault-X account is locked for {minutes} minutes. "
            "Wasn't that you? Check in the audit log where it came from.",
            failed=max_failed,
            minutes=lockout_minutes,
        ),
        priority=ntfy.WAARSCHUWING,
        tags=("lock",),
        click="/audit?outcome=failure",
    )
