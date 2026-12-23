"""deploy/debian/backup.sh: which files the nightly rotation keeps."""

from __future__ import annotations

import os
import subprocess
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
