#!/usr/bin/env bash
# Zelfupdate-helper van VaultX (root). Zie docs/over-updates.md.
#
# Gestart door vaultx-selfupdate.path zodra VaultX (Beheer > Over & updates > Nu bijwerken) een
# verzoek schrijft in $REQ_DIR/request. Dat verzoek is enkel een release-tag; deze helper beslist:
#
#   1. de tag moet bestaan op de git-origin van $APP_DIR en nieuwer zijn dan wat er draait
#      (geen downgrade, geen willekeurige commit of branch);
#   2. kopie van vaultx.env, nginx-site en systemd-unit;
#   3. update: code naar de tag, pip enkel als backend/requirements.txt verandert, frontend bouwen
#      (de vorige build blijft bewaard); dan de service stoppen, pg_dump van de database (zo mist de
#      back-up niets van wat intussen bewaard is) en starten (de service migreert zelf);
#   4. healthcheck: /health/ready antwoordt 200 met de commit van de tag;
#   5. lukt dat niet: automatisch terug. Eerst `alembic downgrade` naar de revisie van vóór de update
#      (met de nieuwe code, die de downgrade kent); lukt dat niet, dan de dump terugzetten. Daarna
#      de vorige code, pakketten, frontend en config, en opnieuw de healthcheck.
#
# Zijn stand schrijft hij in $STATE_DIR/status.json (VaultX toont die), het logboek in
# $STATE_DIR/update.log. Met de hand (als root) kan ook: selfupdate.sh v1.2.3
set -euo pipefail

# Alles zit in main(): bash leest het script zo volledig in voor "git checkout" het vervangt.
main() {
  APP_DIR=${VAULTX_APP_DIR:-/opt/vaultx}
  ENV_FILE=${VAULTX_ENV_FILE:-/etc/vaultx/vaultx.env}
  BACKUP_DIR=${VAULTX_BACKUP_DIR:-/var/backups/vaultx}
  DB_NAME=${VAULTX_DB_NAME:-vaultx}
  NGINX_SITE=${VAULTX_NGINX_SITE:-/etc/nginx/sites-available/vaultx}
  REQ_DIR=${VAULTX_SELFUPDATE_REQUEST_DIR:-/var/lib/vaultx/selfupdate}
  STATE_DIR=${VAULTX_SELFUPDATE_STATE_DIR:-/var/lib/vaultx-selfupdate}
  SERVICE=${VAULTX_SERVICE:-vaultx}
  HEALTH_URL=${VAULTX_HEALTH_URL:-http://127.0.0.1:8000/health/ready}
  HEALTH_TRIES=${VAULTX_HEALTH_TRIES:-45}
  UNIT=${VAULTX_UNIT:-/etc/systemd/system/$SERVICE.service}
  PY=$APP_DIR/venv/bin/python
  STAMP=$(date +%Y%m%d-%H%M%S)
  STARTED=$(date -Is)

  [ "$(id -u)" -eq 0 ] || { echo "run this as root" >&2; exit 1; }
  install -d -m 755 "$STATE_DIR"
  LOG=$STATE_DIR/update.log

  exec 9>"$STATE_DIR/lock"
  flock -n 9 || { echo "an update is already running" >&2; exit 0; }

  TAG=${1:-}
  if [ -z "$TAG" ]; then
    local req=$REQ_DIR/request
    [ -e "$req" ] || [ -L "$req" ] || exit 0
    # Check and read in one step: open without following a link, then check the opened file itself,
    # so the request can't be swapped for a link between the check and the read.
    TAG=$("$PY" -I - "$req" <<'PYEOF' || true
import os, stat, sys
try:
    fd = os.open(sys.argv[1], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
except OSError:
    sys.exit(0)
with os.fdopen(fd, "rb") as f:
    if stat.S_ISREG(os.fstat(f.fileno()).st_mode):
        line = f.read(120).split(b"\n", 1)[0]
        print("".join(line.decode("ascii", "replace").split()))
PYEOF
)
    rm -f "$req"
    [ -n "$TAG" ] || exit 0
  fi

  # The log and status may name paths and errors: readable for root and the VaultX service only.
  APP_GROUP=$(id -gn "$SERVICE" 2>/dev/null || true)
  : >"$LOG"
  if [ -n "$APP_GROUP" ]; then chgrp "$APP_GROUP" "$LOG"; chmod 640 "$LOG"; else chmod 600 "$LOG"; fi
  # tee stays when systemd stops the service (TERM goes to every process), so a rollback can still log.
  exec > >(trap '' TERM INT HUP; exec tee -a "$LOG") 2>&1

  OLD_SHA=""
  NEW_SHA=""
  OLD_REV=""
  DUMP=""
  RESTARTED=0
  REQS_CHANGED=0
  LAST_STATE=""
  LAST_STEP=""

  status() { # status <state> <step> [bericht]
    LAST_STATE=$1
    LAST_STEP=$2
    STATE_FILE=$STATE_DIR/status.json APP_GROUP=$APP_GROUP "$PY" -I - "$1" "$2" "${3:-}" "$OLD_SHA" "$TAG" "$STARTED" "$DUMP" "$LOG" <<'PYEOF' || true
import json, os, sys, datetime
os.umask(0o077)
state, step, msg, old, tag, started, dump, log = sys.argv[1:9]
try:
    with open(log, encoding="utf-8", errors="replace") as f:
        tail = f.read()[-8000:]
except OSError:
    tail = ""
data = {"state": state, "step": step, "message": msg or None, "from": old[:12] or None, "to": tag,
        "started_at": started, "backup": dump or None, "log": tail,
        "finished_at": None if state == "bezig" else datetime.datetime.now().astimezone().isoformat()}
path = os.environ["STATE_FILE"]
tmp = path + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False)
group = os.environ.get("APP_GROUP")
if group:
    import grp
    os.chown(tmp, 0, grp.getgrnam(group).gr_gid)
os.chmod(tmp, 0o640 if group else 0o600)
os.replace(tmp, path)
PYEOF
  }
  log() { printf '\n==> %s\n' "$*"; status bezig "$*"; }
  fail() { # fout vóór er iets veranderd is
    printf 'ERROR: %s\n' "$1" >&2
    status mislukt "$1" "$1 Nothing was changed."
    exit 1
  }
  # Nooit "bezig" achterlaten: dan weigert VaultX elke volgende update.
  # shellcheck disable=SC2317,SC2329  # via trap
  finish() {
    local code=$?
    trap - EXIT
    if [ "$LAST_STATE" = bezig ]; then
      local note="Nothing was changed."
      [ "$RESTARTED" = 0 ] || note="Check whether Vault-X runs and look at the log."
      status mislukt "$LAST_STEP" "The update to $TAG was cut off at: $LAST_STEP. $note"
    fi
    exit "$code"
  }
  trap finish EXIT
  trap 'exit 143' TERM INT HUP
  alembic() { # alembic met de omgeving van de service, als gebruiker vaultx (runuser -u houdt de omgeving)
    (
      cd "$APP_DIR/backend"
      set -a
      # shellcheck disable=SC1090
      . "$ENV_FILE"
      set +a
      runuser -u vaultx -- "$APP_DIR/venv/bin/alembic" "$@"
    )
  }
  healthy() { # healthy <sha>: /health/ready 200 met die commit
    local body
    for _ in $(seq 1 "$HEALTH_TRIES"); do
      if body=$(curl -fsS --max-time 5 "$HEALTH_URL" 2>/dev/null) && [[ "$body" == *"\"$1"* ]]; then
        return 0
      fi
      sleep 2
    done
    return 1
  }

  status bezig "checking"
  [[ "$TAG" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$ ]] || fail "Not a valid release tag: '$TAG'."
  cd "$APP_DIR"
  [ -z "$(git status --porcelain --untracked-files=no)" ] || fail "Local changes in $APP_DIR (git status)."
  OLD_SHA=$(git rev-parse HEAD)
  OLD_BRANCH=$(git symbolic-ref -q --short HEAD || true)

  log "Fetching releases from $(git remote get-url origin 2>/dev/null || echo origin)"
  git fetch --prune --tags origin || fail "git fetch failed."
  NEW_SHA=$(git rev-parse -q --verify "refs/tags/$TAG^{commit}") || fail "Tag $TAG does not exist on the origin."
  # Optioneel (VX-14): enkel tags met een geldige handtekening van een toegelaten sleutel. Een
  # bestand in het formaat van ssh allowed_signers (zie docs/over-updates.md); GPG-tags kunnen met
  # VAULTX_UPDATE_GPG_VERIFY=1 en de sleutels in de keyring van root.
  if [ -n "${VAULTX_UPDATE_ALLOWED_SIGNERS:-}" ]; then
    git -c gpg.format=ssh -c gpg.ssh.allowedSignersFile="$VAULTX_UPDATE_ALLOWED_SIGNERS" verify-tag "$TAG" ||
      fail "The signature of $TAG is wrong or missing (VAULTX_UPDATE_ALLOWED_SIGNERS)."
  elif [ "${VAULTX_UPDATE_GPG_VERIFY:-0}" = 1 ]; then
    git verify-tag "$TAG" || fail "The GPG signature of $TAG is wrong or missing."
  fi
  [ "$NEW_SHA" != "$OLD_SHA" ] || { status gelukt "done" "$TAG already runs."; exit 0; }
  git merge-base --is-ancestor "$OLD_SHA" "$NEW_SHA" ||
    fail "$TAG is not newer than what runs here; going back to an older version is only possible by hand."
  OLD_REV=$(alembic current 2>/dev/null | awk 'NF{print $1; exit}') || OLD_REV=""
  [ -n "$OLD_REV" ] || fail "Cannot read the current migration (alembic current)."
  echo "now: $(git rev-parse --short "$OLD_SHA") (migration $OLD_REV), next: $TAG ($(git rev-parse --short "$NEW_SHA"))"

  # With VAULTX_BACKUP_AGE_RECIPIENTS (as in backup.sh) the backup of this update ends up encrypted
  # with age too. The plain dump is only needed while a rollback is still possible.
  # Looked up like the nightly backup: this environment, vaultx-backup.service, then the env file.
  AGE_RCP=${VAULTX_BACKUP_AGE_RECIPIENTS:-}
  [ -n "$AGE_RCP" ] || AGE_RCP=$(systemctl show -p Environment --value vaultx-backup.service 2>/dev/null |
    tr ' ' '\n' | sed -n 's/^VAULTX_BACKUP_AGE_RECIPIENTS=//p' | tail -n 1 || true)
  [ -n "$AGE_RCP" ] || AGE_RCP=$(sed -n 's/^VAULTX_BACKUP_AGE_RECIPIENTS=//p' "$ENV_FILE" 2>/dev/null |
    tail -n 1 | tr -d "\"'" || true)
  seal_backup() { # seal_backup <file>...: encrypt with age, then remove the plain file
    [ -n "$AGE_RCP" ] || return 0
    local args f
    if [ -f "$AGE_RCP" ]; then args=(-R "$AGE_RCP"); else args=(-r "$AGE_RCP"); fi
    for f in "$@"; do
      [ -f "$f" ] || continue
      if (umask 077 && age "${args[@]}" -o "$f.age.part" "$f") && mv "$f.age.part" "$f.age"; then
        rm -f "$f"
      else
        rm -f "$f.age.part"
        echo "WARNING: could not encrypt $f; it stays unencrypted" >&2
      fi
    done
  }
  [ -z "$AGE_RCP" ] || command -v age >/dev/null || fail "VAULTX_BACKUP_AGE_RECIPIENTS is set but 'age' is missing (apt install age)."
  dump_to() { # dump_to <file>: complete or not there at all
    if (umask 077 && runuser -u postgres -- pg_dump -Fc "$DB_NAME" >"$1.part") && mv "$1.part" "$1"; then return 0; fi
    rm -f "$1.part"
    return 1
  }
  log "Copying the config to $BACKUP_DIR"
  install -d -m 700 "$BACKUP_DIR"
  install -m 600 "$ENV_FILE" "$BACKUP_DIR/vaultx-$STAMP.env"
  for f in "$UNIT" "$NGINX_SITE"; do
    if [ -e "$f" ]; then cp -a "$f" "$f.bak-$STAMP"; fi
  done

  # Vanaf hier: bij elke fout automatisch terug.
  # shellcheck disable=SC2317,SC2329  # via trap ERR
  rollback() {
    trap - ERR
    trap '' TERM INT HUP
    set +e
    printf '\nERROR while updating: going back to %s.\n' "$(git rev-parse --short "$OLD_SHA")" >&2
    status bezig "rolling back"
    if [ "$RESTARTED" = 1 ]; then
      systemctl stop "$SERVICE"
      local now_rev
      now_rev=$(alembic current 2>/dev/null | awk 'NF{print $1; exit}')
      if [ -n "$now_rev" ] && [ "$now_rev" != "$OLD_REV" ]; then
        echo "undoing the migrations: $now_rev -> $OLD_REV"
        if ! alembic downgrade "$OLD_REV"; then
          # First keep the database as it is now: what was saved after the restart is only in there.
          # Without that copy nothing is dropped. --force: one open connection would stop the restore.
          local now_dump=$BACKUP_DIR/vaultx-$STAMP-na-$TAG.dump
          echo "downgrade failed: restoring the backup ($DUMP); how it is now stays in $now_dump" >&2
          [ -s "$DUMP" ] && dump_to "$now_dump" &&
            runuser -u postgres -- dropdb --force --if-exists "$DB_NAME" &&
            runuser -u postgres -- createdb -O vaultx -E UTF8 -T template0 "$DB_NAME" &&
            runuser -u postgres -- pg_restore -d "$DB_NAME" "$DUMP"
        fi
      fi
    fi
    if [ -n "$OLD_BRANCH" ]; then git checkout -q -B "$OLD_BRANCH" "$OLD_SHA"; else git checkout -q --detach "$OLD_SHA"; fi
    [ "$REQS_CHANGED" = 1 ] && "$APP_DIR/venv/bin/pip" install --quiet -r backend/requirements.txt
    rm -rf frontend/dist.new
    if [ -d frontend/dist.prev ]; then rm -rf frontend/dist && mv frontend/dist.prev frontend/dist; fi
    for f in "$UNIT" "$NGINX_SITE"; do [ -e "$f.bak-$STAMP" ] && cp -a "$f.bak-$STAMP" "$f"; done
    systemctl daemon-reload
    nginx -t >/dev/null 2>&1 && systemctl reload nginx
    if [ "$RESTARTED" = 1 ]; then
      systemctl start "$SERVICE"
      if healthy "$OLD_SHA"; then
        seal_backup "$DUMP" "$BACKUP_DIR/vaultx-$STAMP-na-$TAG.dump" "$BACKUP_DIR/vaultx-$STAMP.env"
        status teruggezet "done" "The update to $TAG failed; Vault-X runs on $(git rev-parse --short "$OLD_SHA") again. See the log."
      else
        status mislukt "rolling back" "The update to $TAG failed and the previous version does not come up either. Restore the backup as in docs/backup.md: $DUMP"
      fi
    else
      seal_backup "$DUMP" "$BACKUP_DIR/vaultx-$STAMP.env"
      status teruggezet "done" "The update to $TAG failed before the restart; nothing was changed. See the log."
    fi
    exit 1
  }
  trap rollback ERR
  trap rollback TERM INT HUP
  # De unit zet umask 077 (voor back-up en logboek). Code, pakketten en frontend moeten leesbaar zijn
  # voor de service en nginx, ook wat rollback terugzet.
  umask 022

  log "Moving the code to $TAG"
  git checkout -q --detach "$NEW_SHA"

  if ! git diff --quiet "$OLD_SHA" "$NEW_SHA" -- backend/requirements.txt; then
    REQS_CHANGED=1
    log "Python packages"
    "$APP_DIR/venv/bin/pip" install --quiet -r backend/requirements.txt
  fi

  log "Building the web interface"
  rm -rf frontend/dist.new frontend/dist.prev
  (cd frontend && npm ci --no-audit --no-fund --ignore-scripts && npm run build -- --outDir dist.new --emptyOutDir)
  if [ -d frontend/dist ]; then mv frontend/dist frontend/dist.prev; fi
  mv frontend/dist.new frontend/dist

  log "systemd unit and nginx config"
  if ! cmp -s deploy/debian/vaultx.service "$UNIT"; then install -m 644 deploy/debian/vaultx.service "$UNIT"; fi
  if ! cmp -s deploy/debian/nginx-vaultx.conf "$NGINX_SITE"; then install -m 644 deploy/debian/nginx-vaultx.conf "$NGINX_SITE"; fi
  # De TLS-snippet opnieuw schrijven zoals update.sh (bv. de doorsturing naar https van 13/12),
  # enkel als er al https is; het certificaat blijft. Ook de vorige nginx-config werkt ermee.
  if [ -e "${VAULTX_TLS_DIR:-/etc/vaultx/tls}/nginx-tls.conf" ] && [ -e deploy/debian/tls-cert.sh ]; then
    VAULTX_TLS_NO_RELOAD=1 bash deploy/debian/tls-cert.sh >/dev/null
  fi
  systemctl daemon-reload
  nginx -t
  systemctl reload nginx

  log "Stopping and backing up the database to $BACKUP_DIR"
  RESTARTED=1
  systemctl stop "$SERVICE"
  dump_to "$BACKUP_DIR/vaultx-$STAMP-voor-$TAG.dump"
  DUMP=$BACKUP_DIR/vaultx-$STAMP-voor-$TAG.dump
  echo "database: $DUMP"

  log "Starting (migrations run at start-up)"
  systemctl start "$SERVICE"
  log "Health check"
  healthy "$NEW_SHA" || false

  trap - ERR
  trap '' TERM INT HUP
  rm -rf frontend/dist.prev
  for f in "$UNIT" "$NGINX_SITE"; do rm -f "$f.bak-$STAMP"; done
  seal_backup "$DUMP" "$BACKUP_DIR/vaultx-$STAMP.env"
  [ -e "$DUMP" ] || DUMP=$DUMP.age
  status gelukt "done" "Vault-X now runs on $TAG. Backup from before: $DUMP"
  printf '\n==> Done: Vault-X runs on %s\n' "$TAG"
}

main "$@"
