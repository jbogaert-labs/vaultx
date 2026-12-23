"""deploy/debian/selfupdate.sh (zelfupdate-helper) met nagemaakte systemctl, curl, pg_dump, alembic, npm.

Echte git en bash: een origin met twee releases (v0.1.0 en v0.2.0), een installatie op v0.1.0. De
nagemaakte ``systemctl start`` "migreert" (de database krijgt de revisie uit ``backend/rev`` van de
code) en zet de healthcheck op de commit die draait, tenzij die commit kapot moet zijn.
"""

from __future__ import annotations

import json
import os
import shutil
import stat
import subprocess
import sys
import tempfile
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "deploy" / "debian" / "selfupdate.sh"

pytestmark = pytest.mark.skipif(
    shutil.which("bash") is None or shutil.which("git") is None or shutil.which("flock") is None,
    reason="bash, git en flock nodig",
)

STUBS = {
    "id": 'if [ "${1:-}" = "-u" ]; then echo 0; else /usr/bin/id "$@"; fi\n',
    "runuser": 'while [ "$1" != "--" ]; do shift; done; shift; exec "$@"\n',
    "pg_dump": """echo pg_dump >>"$FAKE/calls"
[ ! -f "$FAKE/dump_fails" ] || exit 1
echo "dump van $(cat "$FAKE/db_rev")"
""",
    "dropdb": 'echo "dropdb $*" >>"$FAKE/calls"\n',
    "createdb": 'echo createdb >>"$FAKE/calls"\n',
    "pg_restore": 'echo pg_restore >>"$FAKE/calls"; echo 0001 >"$FAKE/db_rev"\n',
    "nginx": "exit 0\n",
    "curl": '[ -f "$FAKE/health" ] && cat "$FAKE/health" || exit 22\n',
    "systemctl": """case "$1" in
  restart|start)
    cp "$APP/backend/rev" "$FAKE/db_rev"
    sha=$(git -C "$APP" rev-parse HEAD)
    if [ "$sha" != "${FAKE_BROKEN:-}" ]; then
      printf '{"status":"ok","commit":"%s"}' "$sha" >"$FAKE/health"
    fi ;;
  stop) rm -f "$FAKE/health" ;;
esac
echo "systemctl $*" >>"$FAKE/calls"
""",
    "npm": """if [ "$1" = "run" ]; then mkdir -p dist.new && git rev-parse HEAD >dist.new/index.html; fi
""",
}

ALEMBIC = """#!/usr/bin/env bash
case "$1" in
  current) echo "$(cat "$FAKE/db_rev") (head)" ;;
  downgrade)
    if [ -n "${FAKE_DOWNGRADE_FAIL:-}" ]; then echo "downgrade kapot" >&2; exit 1; fi
    echo "$2" >"$FAKE/db_rev"; echo "downgrade $2" >>"$FAKE/calls" ;;
esac
"""


def _exe(path: Path, body: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(body if body.startswith("#!") else "#!/usr/bin/env bash\n" + body)
    path.chmod(path.stat().st_mode | stat.S_IEXEC)


def _git(cwd: Path, *args: str) -> str:
    env = {
        **os.environ,
        "GIT_AUTHOR_NAME": "t",
        "GIT_AUTHOR_EMAIL": "t@example.invalid",
        "GIT_COMMITTER_NAME": "t",
        "GIT_COMMITTER_EMAIL": "t@example.invalid",
    }
    return subprocess.run(
        ["git", "-c", "init.defaultBranch=main", *args],
        cwd=cwd,
        env=env,
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


def _commit(work: Path, rev: str, reqs: str, tag: str) -> str:
    (work / "backend").mkdir(exist_ok=True)
    (work / "backend" / "rev").write_text(f"{rev}\n")
    (work / "backend" / "requirements.txt").write_text(reqs)
    (work / "frontend").mkdir(exist_ok=True)
    (work / "frontend" / "package.json").write_text("{}\n")
    (work / "deploy" / "debian").mkdir(parents=True, exist_ok=True)
    (work / "deploy" / "debian" / "vaultx.service").write_text(f"[Service]\n# {rev}\n")
    (work / "deploy" / "debian" / "nginx-vaultx.conf").write_text(f"# {rev}\n")
    _git(work, "add", "-A")
    _git(work, "commit", "-qm", tag)
    _git(work, "tag", tag)
    return _git(work, "rev-parse", "HEAD")


@pytest.fixture
def setup(tmp_path: Path):
    work = tmp_path / "work"
    work.mkdir()
    _git(work, "init", "-q")
    v1 = _commit(work, "0001", "fastapi==1\n", "v0.1.0")
    v2 = _commit(work, "0002", "fastapi==2\n", "v0.2.0")
    origin = tmp_path / "origin.git"
    _git(tmp_path, "clone", "-q", "--bare", str(work), str(origin))
    app = tmp_path / "app"
    _git(tmp_path, "clone", "-q", str(origin), str(app))
    _git(app, "checkout", "-q", "-B", "main", v1)
    (app / "frontend" / "dist").mkdir()
    (app / "frontend" / "dist" / "index.html").write_text(v1)
    fake = tmp_path / "fake"
    fake.mkdir()
    (fake / "db_rev").write_text("0001\n")
    (fake / "health").write_text(json.dumps({"commit": v1}))
    bin_ = tmp_path / "bin"
    for name, body in STUBS.items():
        _exe(bin_ / name, body)
    venv = app / "venv" / "bin"
    venv.mkdir(parents=True)
    os.symlink(sys.executable, venv / "python")
    _exe(venv / "pip", 'echo "pip $*" >>"$FAKE/calls"\n')
    _exe(venv / "alembic", ALEMBIC)
    env_file = tmp_path / "vaultx.env"
    env_file.write_text("VAULTX_DATABASE_URL=postgresql://x\n")
    unit = tmp_path / "vaultx.service"
    unit.write_text("[Service]\n# 0001\n")
    site = tmp_path / "nginx-site"
    site.write_text("# 0001\n")
    env = {
        **os.environ,
        "PATH": f"{bin_}:{os.environ['PATH']}",
        "FAKE": str(fake),
        "APP": str(app),
        "VAULTX_APP_DIR": str(app),
        "VAULTX_ENV_FILE": str(env_file),
        "VAULTX_BACKUP_DIR": str(tmp_path / "backups"),
        "VAULTX_NGINX_SITE": str(site),
        "VAULTX_UNIT": str(unit),
        "VAULTX_SELFUPDATE_REQUEST_DIR": str(tmp_path / "req"),
        "VAULTX_SELFUPDATE_STATE_DIR": str(tmp_path / "state"),
        "VAULTX_HEALTH_TRIES": "2",
    }
    return {"app": app, "fake": fake, "env": env, "v1": v1, "v2": v2, "tmp": tmp_path, "unit": unit}


def run(s, *args: str, **extra: str) -> tuple[subprocess.CompletedProcess, dict]:
    proc = subprocess.run(
        ["bash", str(SCRIPT), *args], env={**s["env"], **extra}, capture_output=True, text=True, timeout=120
    )
    status_file = s["tmp"] / "state" / "status.json"
    status = json.loads(status_file.read_text()) if status_file.exists() else {}
    return proc, status


def head(s) -> str:
    return _git(s["app"], "rev-parse", "HEAD")


def test_update_to_a_newer_release(setup):
    proc, st = run(setup, "v0.2.0")
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert st["state"] == "gelukt" and st["to"] == "v0.2.0"
    assert head(setup) == setup["v2"]
    assert (setup["fake"] / "db_rev").read_text().strip() == "0002"
    assert (setup["app"] / "frontend" / "dist" / "index.html").read_text().strip() == setup["v2"]
    assert not (setup["app"] / "frontend" / "dist.prev").exists()
    assert Path(st["backup"]).exists()
    calls = (setup["fake"] / "calls").read_text()
    assert "pip install --quiet -r backend/requirements.txt" in calls  # requirements veranderden
    assert "# 0002" in setup["unit"].read_text()
    # The dump is made after the slow steps, while Vault-X is stopped: nothing saved meanwhile is missing.
    order = [c for c in calls.splitlines() if c.startswith(("pip", "pg_dump", "systemctl st"))]
    assert [c.split()[0] if "systemctl" not in c else c for c in order] == [
        "pip",
        "systemctl stop vaultx",
        "pg_dump",
        "systemctl start vaultx",
    ]


def test_unhealthy_update_rolls_back_migrations_code_and_ui(setup):
    proc, st = run(setup, "v0.2.0", FAKE_BROKEN=setup["v2"])
    assert proc.returncode == 1
    assert st["state"] == "teruggezet", proc.stdout + proc.stderr
    assert head(setup) == setup["v1"]
    assert _git(setup["app"], "symbolic-ref", "--short", "HEAD") == "main"
    assert (setup["fake"] / "db_rev").read_text().strip() == "0001"
    assert "downgrade 0001" in (setup["fake"] / "calls").read_text()
    assert (setup["app"] / "frontend" / "dist" / "index.html").read_text().strip() == setup["v1"]
    assert "# 0001" in setup["unit"].read_text()
    assert json.loads((setup["fake"] / "health").read_text())["commit"] == setup["v1"]


def test_failed_downgrade_restores_the_dump(setup):
    proc, st = run(setup, "v0.2.0", FAKE_BROKEN=setup["v2"], FAKE_DOWNGRADE_FAIL="1")
    assert st["state"] == "teruggezet", proc.stdout + proc.stderr
    calls = (setup["fake"] / "calls").read_text()
    assert "dropdb --force" in calls and "pg_restore" in calls
    assert head(setup) == setup["v1"]
    # What was saved after the update stays in a dump of its own.
    kept = list((setup["tmp"] / "backups").glob("*-na-v0.2.0.dump"))
    assert len(kept) == 1 and kept[0].read_text() == "dump van 0002\n"


def test_without_a_dump_the_update_goes_back_and_vaultx_starts_again(setup):
    (setup["fake"] / "dump_fails").touch()
    proc, st = run(setup, "v0.2.0")
    assert st["state"] == "teruggezet", proc.stdout + proc.stderr
    assert head(setup) == setup["v1"]
    calls = (setup["fake"] / "calls").read_text()
    assert "dropdb" not in calls and calls.strip().endswith("systemctl start vaultx")
    assert not list((setup["tmp"] / "backups").glob("*.dump*"))


def test_refuses_downgrades_branches_and_unknown_tags(setup):
    for tag, why in [("main", "Geen geldige release-tag"), ("v9.9.9", "bestaat niet")]:
        proc, st = run(setup, tag)
        assert proc.returncode == 1
        assert st["state"] == "mislukt" and why in st["message"], st
        assert head(setup) == setup["v1"]
    assert run(setup, "v0.2.0")[1]["state"] == "gelukt"
    proc, st = run(setup, "v0.1.0")
    assert st["state"] == "mislukt" and "niet nieuwer" in st["message"]
    assert head(setup) == setup["v2"]


def test_reads_and_removes_the_request_of_vaultx(setup):
    req = setup["tmp"] / "req"
    req.mkdir()
    (req / "request").write_text("v0.2.0\n")
    proc, st = run(setup)
    assert proc.returncode == 0, proc.stdout + proc.stderr
    assert not (req / "request").exists()
    assert st["state"] == "gelukt" and head(setup) == setup["v2"]


def test_symlinked_request_is_ignored(setup):
    req = setup["tmp"] / "req"
    req.mkdir()
    target = setup["tmp"] / "elders"
    target.write_text("v0.2.0\n")
    os.symlink(target, req / "request")
    proc, _ = run(setup)
    assert proc.returncode == 0
    assert not (req / "request").exists() and target.exists()
    assert head(setup) == setup["v1"]


def test_log_and_status_are_not_world_readable(setup):
    """The log and status may name paths and errors: root and the service only."""
    proc, st = run(setup, "v0.2.0")
    assert st["state"] == "gelukt", proc.stdout + proc.stderr
    for name in ("status.json", "update.log"):
        mode = (setup["tmp"] / "state" / name).stat().st_mode
        assert mode & 0o007 == 0, (name, oct(mode))


AGE = """out=""
while [ $# -gt 0 ]; do
  case "$1" in -o) out=$2; shift 2 ;; -r|-R) shift 2 ;; *) in=$1; shift ;; esac
done
{ echo "age-encrypted"; cat "$in"; } >"$out"
"""


def test_with_backup_encryption_the_update_backup_ends_up_encrypted(setup):
    """With VAULTX_BACKUP_AGE_RECIPIENTS no plain dump or env copy stays behind after the update."""
    _exe(setup["tmp"] / "bin" / "age", AGE)
    proc, st = run(setup, "v0.2.0", VAULTX_BACKUP_AGE_RECIPIENTS="age1example")
    assert st["state"] == "gelukt", proc.stdout + proc.stderr
    names = sorted(p.name.split("-", 2)[-1] for p in (setup["tmp"] / "backups").iterdir())
    assert all(n.endswith(".age") for n in names), names
    assert st["backup"].endswith(".dump.age") and Path(st["backup"]).read_text().startswith("age-encrypted")


def _mode(path: Path) -> int:
    return stat.S_IMODE(path.stat().st_mode)


@pytest.mark.parametrize("broken", [False, True])
def test_code_stays_readable_under_the_umask_of_the_unit(setup, broken):
    """vaultx-selfupdate.service sets UMask=0077: code and frontend still have to be readable for the
    service and nginx (also after a rollback), and the backup for root only."""
    extra = {"FAKE_BROKEN": setup["v2"]} if broken else {}
    proc = subprocess.run(
        ["bash", "-c", 'umask 077; exec bash "$0" v0.2.0', str(SCRIPT)],
        env={**setup["env"], **extra},
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert proc.returncode == (1 if broken else 0), proc.stdout + proc.stderr
    app = setup["app"]
    for rel in ("backend/rev", "backend/requirements.txt", ".git/HEAD"):
        assert _mode(app / rel) & 0o044 == 0o044, rel
    if not broken:
        assert _mode(app / "frontend" / "dist") & 0o055 == 0o055
        assert _mode(app / "frontend" / "dist" / "index.html") & 0o044 == 0o044
    backups = setup["tmp"] / "backups"
    assert _mode(backups) == 0o700
    assert [_mode(f) for f in backups.iterdir()] == [0o600, 0o600]


def _stop_during(s, stub: str) -> tuple[subprocess.CompletedProcess, dict]:
    """Stops the helper like systemd does (TERM) while the given command runs."""
    _exe(s["tmp"] / "bin" / stub, 'kill -TERM "$(cat "$FAKE/helper.pid")"; sleep 0.2\n')
    proc = subprocess.run(
        ["bash", "-c", 'echo $$ >"$FAKE/helper.pid"; exec bash "$0" v0.2.0', str(SCRIPT)],
        env=s["env"],
        capture_output=True,
        text=True,
        timeout=120,
    )
    return proc, json.loads((s["tmp"] / "state" / "status.json").read_text())


def test_stopped_before_the_change_does_not_stay_busy(setup):
    proc, st = _stop_during(setup, "runuser")
    assert proc.returncode != 0
    assert st["state"] == "mislukt" and st["finished_at"], proc.stdout + proc.stderr
    assert head(setup) == setup["v1"]


def test_stopped_during_the_dump_starts_vaultx_again(setup):
    proc, st = _stop_during(setup, "pg_dump")
    assert proc.returncode != 0
    assert st["state"] == "teruggezet", proc.stdout + proc.stderr
    assert head(setup) == setup["v1"]
    assert (setup["fake"] / "calls").read_text().strip().endswith("systemctl start vaultx")


def test_stopped_halfway_rolls_back(setup):
    proc, st = _stop_during(setup, "npm")
    assert proc.returncode != 0
    assert st["state"] == "teruggezet", proc.stdout + proc.stderr
    assert head(setup) == setup["v1"]
    assert (setup["app"] / "frontend" / "dist" / "index.html").read_text().strip() == setup["v1"]


@pytest.mark.skipif(os.geteuid() != 0 or shutil.which("runuser") is None, reason="needs root and runuser")
def test_repair_permissions_before_the_start(tmp_path):
    """An update by an older helper left the new files readable for root only; vaultx.service repairs
    that before it starts."""
    script = SCRIPT.with_name("repair-permissions.sh")
    base = Path(tempfile.mkdtemp(dir="/tmp"))
    base.chmod(0o755)
    try:
        for rel in (
            "backend/app/__init__.py",
            "backend/app/main.py",
            "frontend/dist/index.html",
            ".git/HEAD",
        ):
            (base / rel).parent.mkdir(parents=True, exist_ok=True)
            (base / rel).write_text("x")
            (base / rel).chmod(0o600)
            if not rel.startswith(".git"):
                (base / rel).parent.chmod(0o700)
        secret = base / "other.env"
        secret.write_text("x")
        secret.chmod(0o600)
        env = {**os.environ, "VAULTX_APP_DIR": str(base), "VAULTX_SERVICE_USER": "nobody"}
        first = subprocess.run(["sh", str(script)], env=env, capture_output=True, text=True, check=True)
        assert "restoring the permissions" in first.stdout
        assert _mode(base / "backend/app/main.py") == 0o644 and _mode(base / "backend/app") == 0o755
        assert _mode(base / "frontend/dist/index.html") == 0o644
        assert _mode(secret) == 0o600
        again = subprocess.run(["sh", str(script)], env=env, capture_output=True, text=True, check=True)
        assert again.stdout == ""
    finally:
        shutil.rmtree(base)
    unit = SCRIPT.with_name("vaultx.service").read_text()
    assert unit.index("repair-permissions.sh") < unit.index("alembic upgrade head")
