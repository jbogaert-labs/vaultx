"""deploy/debian/backup.sh: which files the nightly rotation keeps."""

from __future__ import annotations

import os
import subprocess
import time
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "deploy" / "debian" / "backup.sh"


def _run(tmp_path: Path, **env: str) -> list[str]:
    stubs = tmp_path / "bin"
    stubs.mkdir(exist_ok=True)
    for name, body in (("runuser", "echo dump"), ("age", "cat")):
        (stubs / name).write_text(f"#!/bin/sh\n{body}\n")
        (stubs / name).chmod(0o755)
    (tmp_path / "vaultx.env").write_text("X=1\n")
    out = tmp_path / "backups"
    subprocess.run(
        ["bash", str(SCRIPT)],
        check=True,
        capture_output=True,
        env={
            "PATH": f"{stubs}:{os.environ['PATH']}",
            "VAULTX_BACKUP_DIR": str(out),
            "VAULTX_ENV_FILE": str(tmp_path / "vaultx.env"),
            "VAULTX_BACKUP_KEEP": "3",
            **env,
        },
    )
    return sorted(p.name for p in out.iterdir())


def test_rotation_counts_backups_of_every_kind_together(tmp_path):
    out = tmp_path / "backups"
    out.mkdir()
    for day in (1, 2, 3):
        for ext in ("dump", "env"):
            (out / f"vaultx-2026120{day}-031500.{ext}").write_text("old")
    (out / "notes.txt").write_text("not ours")
    names = _run(tmp_path, VAULTX_BACKUP_AGE_RECIPIENTS="age1example")
    assert "vaultx-20261201-031500.dump" not in names and "vaultx-20261201-031500.env" not in names
    assert "vaultx-20261202-031500.dump" in names and "notes.txt" in names
    assert len([n for n in names if n.endswith(".dump.age")]) == 1

    # Three nights later nothing of the old kind is left.
    for day in (28, 29):
        (out / f"vaultx-202612{day}-031500.dump.age").write_text("new")
        (out / f"vaultx-202612{day}-031500.env.age").write_text("new")
    names = _run(tmp_path, VAULTX_BACKUP_AGE_RECIPIENTS="age1example")
    assert not [n for n in names if n.endswith((".dump", ".env"))]


def test_first_backup_in_an_empty_folder(tmp_path):
    names = _run(tmp_path)
    assert [n.rsplit(".", 1)[1] for n in names] == ["dump", "env"]


def _database(tmp_path: Path, url: str, recovery: str = "f") -> tuple[int, str]:
    """(exit code, which pg_dump ran) for a Vault-X with this address of the database."""
    stubs = tmp_path / "bin"
    stubs.mkdir(exist_ok=True)
    calls = tmp_path / "calls"
    calls.unlink(missing_ok=True)
    log = f'echo "$0 $PGUSER:$PGPASSWORD@$PGHOST:$PGPORT/$PGDATABASE $PGSSLMODE" >> {calls}\n'
    for name, body in (
        ("runuser", log + "echo dump"),
        ("pg_dump", log + "echo dump"),
        ("psql", f"echo {recovery}"),
    ):
        (stubs / name).write_text(f"#!/bin/sh\n{body}\n")
        (stubs / name).chmod(0o755)
    (tmp_path / "vaultx.env").write_text(f"VAULTX_DATABASE_URL={url}\nX=$(touch {tmp_path}/ran)\n")
    res = subprocess.run(
        ["bash", str(SCRIPT)],
        check=False,
        capture_output=True,
        env={
            "PATH": f"{stubs}:{os.environ['PATH']}",
            "VAULTX_BACKUP_DIR": str(tmp_path / "backups"),
            "VAULTX_ENV_FILE": str(tmp_path / "vaultx.env"),
        },
    )
    assert not (tmp_path / "ran").exists()
    return res.returncode, calls.read_text().replace(f"{stubs}/", "").strip() if calls.exists() else ""


def test_backup_follows_the_database_of_vaultx(tmp_path):
    local = "postgresql+psycopg://vaultx:pw@127.0.0.1:5432/vaultx"
    assert _database(tmp_path, local) == (0, "runuser :@:/")
    shared = "postgresql+psycopg://vaultx:p%40w%20d@192.168.1.161:5433/kluis?sslmode=require"
    assert _database(tmp_path, shared) == (0, "pg_dump vaultx:p@w d@192.168.1.161:5433/kluis require")
    several = "postgresql+psycopg://vaultx:pw@/vaultx?host=10.0.0.1:5432&host=10.0.0.2:5432"
    assert _database(tmp_path, several) == (0, "pg_dump vaultx:pw@10.0.0.1,10.0.0.2:5432,5432/vaultx")


def test_no_backup_of_a_server_that_is_not_the_primary(tmp_path):
    shared = "postgresql+psycopg://vaultx:pw@192.168.1.161/vaultx"
    code, calls = _database(tmp_path, shared, recovery="t")
    assert code != 0 and calls == ""
    assert not list((tmp_path / "backups").glob("*.dump"))


def test_reports_the_outcome_and_leaves_no_half_files(tmp_path):
    app = tmp_path / "app"
    (app / "venv/bin").mkdir(parents=True)
    (app / "backend").mkdir()
    python = app / "venv/bin/python"
    python.write_text(f'#!/bin/sh\necho "$@" >> {tmp_path}/reports\nexit 1\n')  # reporting itself fails
    python.chmod(0o755)
    out = tmp_path / "backups"
    out.mkdir()
    for name, age in (
        ("vaultx-20260101-031500.dump.part", 3 * 86400),
        ("vaultx-20260102-031500.dump.part", 60),
    ):
        (out / name).write_text("half")
        then = time.time() - age
        os.utime(out / name, (then, then))
    names = _run(tmp_path, VAULTX_APP_DIR=str(app))
    assert [n for n in names if n.endswith(".part")] == ["vaultx-20260102-031500.dump.part"]

    (tmp_path / "bin/runuser").write_text("#!/bin/sh\necho half\nexit 3\n")
    env = {
        "PATH": f"{tmp_path / 'bin'}:{os.environ['PATH']}",
        "VAULTX_BACKUP_DIR": str(out),
        "VAULTX_ENV_FILE": str(tmp_path / "vaultx.env"),
        "VAULTX_APP_DIR": str(app),
    }
    res = subprocess.run(["bash", str(SCRIPT)], check=False, capture_output=True, env=env)
    assert res.returncode == 3
    assert sorted(p.name for p in out.iterdir()) == names
    ok, failed = (tmp_path / "reports").read_text().splitlines()
    assert ok.startswith("-m app.cli backup-report backup ok --env-file") and ok.endswith(".dump")
    assert "backup failed" in failed
