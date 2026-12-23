"""The nightly backup reports itself, and the apps follow after a restore."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app import cli
from app.core.config import get_settings
from app.core.db import get_sessionmaker
from app.models import AuditLog, VaultAccount, VaultOrg
from app.services import backup_status, ntfy
from app.services.doctor import INFO, OK, WARN, run_checks
from tests.test_vault_org_ciphers import _setup


async def _check() -> list[tuple[str, str]]:
    async with get_sessionmaker()() as db:
        found = await run_checks(db, get_settings(), only={"back-up"})
    assert {f.check for f in found} == {"back-up"}
    return [(f.level, f.message) for f in found]


async def test_system_status_shows_the_last_backup_and_check(app):
    [(level, message)] = await _check()
    assert level == INFO and "nog geen back-up" in message

    await cli.backup_report("backup", "ok", "vaultx-1.dump")
    done, check = await _check()
    assert done[0] == OK and check[0] == INFO and "Nog nooit gecontroleerd" in check[1]

    await cli.backup_report("verify", "skipped", "vaultx-1.dump.age")
    assert (await _check())[1][0] == INFO, "skipped is not the same as succeeded"
    await cli.backup_report("verify", "ok", "vaultx-1.dump")
    assert [level for level, _text in await _check()] == [OK, OK]
    await cli.backup_report("verify", "failed", "vaultx-1.dump")
    assert (await _check())[1][0] == WARN

    await cli.backup_report("backup", "failed", None)
    level, message = (await _check())[0]
    assert level == WARN and "laatste geslaagde back-up" in message
    async with get_sessionmaker()() as db:
        rows = (await db.scalars(select(AuditLog).where(AuditLog.action == "backup.run"))).all()
        assert [r.outcome for r in rows] == ["success", "failure"]
        await cli.backup_report("backup", "ok", None)
        later = datetime.now(UTC) + timedelta(days=3)
        assert (await backup_status.findings(db, later))[0].level == WARN


@pytest.mark.parametrize("infra", [True, False])
async def test_a_failed_backup_goes_to_ntfy_without_clusterforge(app, monkeypatch, infra):
    sent = []

    async def problem(_settings, key, *_args, **_kwargs):
        sent.append(("problem", key))

    async def resolved(_settings, key, *_args, **_kwargs):
        sent.append(("resolved", key))

    monkeypatch.setattr(ntfy, "infra_on", lambda _settings: infra)
    monkeypatch.setattr(ntfy, "problem", problem)
    monkeypatch.setattr(ntfy, "resolved", resolved)
    for result in ("failed", "ok"):
        await cli.backup_report("backup", result, None)
    first = "problem" if infra else "resolved"
    assert sent == [(first, backup_status.RUN_KEY), ("resolved", backup_status.RUN_KEY)]


async def test_after_a_restore_every_app_fetches_its_vault_again(admin, make_client):
    _, _, _, _, (bob, _, bob_bw) = await _setup(admin, make_client)
    old = datetime.now(UTC) - timedelta(days=3)
    async with get_sessionmaker()() as db:
        for row in [*await db.scalars(select(VaultAccount)), *await db.scalars(select(VaultOrg))]:
            row.revision_date = old
        await db.commit()
    seen = datetime.now(UTC).timestamp() * 1000 - 1  # what the app synced before the restore
    assert (await bob.get("/api/accounts/revision-date", headers=bob_bw)).json() < seen
    assert await cli.vault_resync() == 0
    assert (await bob.get("/api/accounts/revision-date", headers=bob_bw)).json() > seen
    async with get_sessionmaker()() as db:
        assert all(o.revision_date > old for o in await db.scalars(select(VaultOrg)))
