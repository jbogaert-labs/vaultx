#!/usr/bin/env bash
# VaultX bijwerken op een Debian-container (zie docs/debian-ct.md, "Updaten").
#
#   sudo /opt/vaultx/deploy/debian/update.sh                 # huidige branch bijwerken
#   sudo /opt/vaultx/deploy/debian/update.sh phase-7/notes-ts9df7   # naar een andere branch
#   VAULTX_UPDATE_ALLOWED_SIGNERS=/etc/vaultx/allowed_signers ...  # enkel ondertekende commits
#
# Stappen: kopie van de config, code ophalen, Python- en frontend-build, VaultX stoppen, back-up van
# de database (zo mist ze niets van wat intussen bewaard is), systemd-unit en nginx-config vernieuwen
# (oude versie blijft als .bak), eenmalig een zelfondertekend certificaat voor https op de container
# zelf (tls-cert.sh), starten (de service migreert zelf) en controleren of /health/ready antwoordt.
#
# Faalt er iets vóór het herstarten (pip, frontend-build, nginx -t), dan zet het script de
# vorige code en Python-pakketten terug. De draaiende VaultX en de vorige UI blijven werken.
set -euo pipefail

# Alles zit in main(): bash leest het script zo volledig in voor "git checkout" het vervangt.
main() {

  APP_DIR=${VAULTX_APP_DIR:-/opt/vaultx}
  ENV_FILE=${VAULTX_ENV_FILE:-/etc/vaultx/vaultx.env}
  BACKUP_DIR=${VAULTX_BACKUP_DIR:-/var/backups/vaultx}
  DB_NAME=${VAULTX_DB_NAME:-vaultx}
  NGINX_SITE=${VAULTX_NGINX_SITE:-/etc/nginx/sites-available/vaultx}
  UNIT=/etc/systemd/system/vaultx.service
  REF=${1:-}
  STAMP=$(date +%Y%m%d-%H%M%S)

  log() { printf '\n==> %s\n' "$*"; }
  die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

  [ "$(id -u)" -eq 0 ] || die "run this as root (sudo)"
  cd "$APP_DIR"
  [ -z "$(git status --porcelain --untracked-files=no)" ] || die "local changes in $APP_DIR; clean up first (git status)"

  node_major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
  if [ "$node_major" -lt 22 ]; then
    echo "NOTE: found Node $(node -v 2>/dev/null || echo '?'); the web interface needs Node 22 or newer (see docs/debian-ct.md)."
  fi

  OLD_BRANCH=$(git symbolic-ref -q --short HEAD || true)
  OLD_SHA=$(git rev-parse HEAD)
  if [ -z "$REF" ] && [ -z "$OLD_BRANCH" ]; then
    die "$APP_DIR is not on a branch (a single commit); name the branch, e.g.: $0 main"
  fi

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
  [ -z "$AGE_RCP" ] || command -v age >/dev/null || die "VAULTX_BACKUP_AGE_RECIPIENTS is set but 'age' is missing (apt install age)."
  log "Copying the config to $BACKUP_DIR"
  install -d -m 700 "$BACKUP_DIR"
  install -m 600 "$ENV_FILE" "$BACKUP_DIR/vaultx-$STAMP.env"
  echo "the code was: $(git rev-parse --abbrev-ref HEAD) @ $(git rev-parse --short HEAD)"

  # Vanaf hier: bij een fout de vorige code en pakketten terug, en VaultX weer aan als het al gestopt was.
  # shellcheck disable=SC2317,SC2329  # via trap ERR
  rollback() {
    trap - ERR
    printf '\nERROR while updating: going back to the previous version (%s).\n' "$(git rev-parse --short "$OLD_SHA")" >&2
    if [ -n "$OLD_BRANCH" ]; then git checkout -q -B "$OLD_BRANCH" "$OLD_SHA"; else git checkout -q "$OLD_SHA"; fi
    "$APP_DIR/venv/bin/pip" install --quiet -r backend/requirements.txt || true
    rm -rf frontend/dist.new
    if [ -d frontend/dist.old ]; then rm -rf frontend/dist && mv frontend/dist.old frontend/dist; fi
    rm -f "$BACKUP_DIR/vaultx-$STAMP.dump.part"
    [ -z "${STOPPED:-}" ] || systemctl start vaultx || true
    printf 'Rolled back. Vault-X keeps running on the previous version; see the error above.\n' >&2
    exit 1
  }
  rm -rf frontend/dist.old
  trap rollback ERR

  log "Fetching the code"
  git fetch --prune origin
  if [ -n "$REF" ]; then
    git checkout -B "$REF" "origin/$REF"
  else
    git pull --ff-only
  fi
  echo "the code is now: $(git rev-parse --abbrev-ref HEAD) @ $(git rev-parse --short HEAD)"
  # Optional, like the self-update: only run code whose commit carries a valid signature. An ssh
  # allowed_signers file (VAULTX_UPDATE_ALLOWED_SIGNERS) or GPG keys in root's keyring
  # (VAULTX_UPDATE_GPG_VERIFY=1). Without a valid signature the previous code comes back.
  if [ -n "${VAULTX_UPDATE_ALLOWED_SIGNERS:-}" ]; then
    git -c gpg.format=ssh -c gpg.ssh.allowedSignersFile="$VAULTX_UPDATE_ALLOWED_SIGNERS" verify-commit HEAD ||
      { echo "ERROR: the signature of $(git rev-parse --short HEAD) is missing or not allowed" >&2; false; }
  elif [ "${VAULTX_UPDATE_GPG_VERIFY:-0}" = 1 ]; then
    git verify-commit HEAD ||
      { echo "ERROR: the GPG signature of $(git rev-parse --short HEAD) is missing or wrong" >&2; false; }
  fi

  log "Python packages"
  "$APP_DIR/venv/bin/pip" install --quiet -r backend/requirements.txt

  log "Building the web interface"
  # In een aparte map en daarna omwisselen: nginx serveert de oude UI tot de nieuwe klaar is.
  rm -rf frontend/dist.new
  (cd frontend && npm ci --no-audit --no-fund --ignore-scripts && npm run build -- --outDir dist.new --emptyOutDir)

  log "Stopping Vault-X and backing up the database to $BACKUP_DIR"
  # After the slow steps and with the service stopped: nothing that was saved meanwhile is missing.
  STOPPED=1
  systemctl stop vaultx
  # Eerst als .part: een afgebroken dump telt anders als echte back-up.
  runuser -u postgres -- pg_dump -Fc "$DB_NAME" > "$BACKUP_DIR/vaultx-$STAMP.dump.part"
  mv "$BACKUP_DIR/vaultx-$STAMP.dump.part" "$BACKUP_DIR/vaultx-$STAMP.dump"
  echo "database: $BACKUP_DIR/vaultx-$STAMP.dump"

  if [ -d frontend/dist ]; then mv frontend/dist frontend/dist.old; fi
  mv frontend/dist.new frontend/dist

  log "systemd unit and nginx config"
  replace() { # replace <nieuw> <doel>: kopieert enkel als het verschilt, bewaart het oude als .bak-<tijd>
    if ! cmp -s "$1" "$2"; then
      [ -e "$2" ] && cp -a "$2" "$2.bak-$STAMP" && echo "kept the old one: $2.bak-$STAMP"
      install -m 644 "$1" "$2"
      echo "renewed: $2"
    fi
  }
  replace deploy/debian/vaultx.service "$UNIT"
  replace deploy/debian/vaultx-backup.service /etc/systemd/system/vaultx-backup.service
  replace deploy/debian/vaultx-backup.timer /etc/systemd/system/vaultx-backup.timer
  # Zelfupdate (Beheer > Over & updates, docs/over-updates.md): de helper draait als root en
  # wacht op een verzoek van VaultX. helper.json zegt VaultX dat de knop er mag zijn.
  replace deploy/debian/vaultx-selfupdate.service /etc/systemd/system/vaultx-selfupdate.service
  replace deploy/debian/vaultx-selfupdate.path /etc/systemd/system/vaultx-selfupdate.path
  install -d -m 755 /var/lib/vaultx-selfupdate
  printf '{"version": 1, "origin": "%s", "installed_at": "%s"}\n' \
    "$(git remote get-url origin 2>/dev/null | sed 's#://[^/@]*@#://#; s/"//g')" "$(date -Is)" \
    >/var/lib/vaultx-selfupdate/helper.json
  chmod 644 /var/lib/vaultx-selfupdate/helper.json
  systemctl daemon-reload
  systemctl enable --quiet --now vaultx-backup.timer
  systemctl enable --quiet --now vaultx-selfupdate.path
  # Welke proxy het echte client-IP mag doorgeven. Staat in een eigen bestand, zodat jouw
  # aanpassing (enkel het IP van NPM) een update overleeft. Enkel aangemaakt als het ontbreekt.
  if [ ! -e /etc/vaultx/nginx-realip.conf ]; then
    install -m 644 deploy/debian/nginx-realip.conf /etc/vaultx/nginx-realip.conf
    echo "created: /etc/vaultx/nginx-realip.conf (put the IP address of your NPM host here)"
  fi
  tls_snippet=/etc/vaultx/tls/nginx-tls.conf
  [ -e "$tls_snippet" ] && cp -a "$tls_snippet" "$tls_snippet.bak-$STAMP"
  VAULTX_TLS_NO_RELOAD=1 bash deploy/debian/tls-cert.sh
  replace deploy/debian/nginx-vaultx.conf "$NGINX_SITE"
  if ! nginx -t; then
    [ -e "$NGINX_SITE.bak-$STAMP" ] && cp -a "$NGINX_SITE.bak-$STAMP" "$NGINX_SITE"
    [ -e "$tls_snippet.bak-$STAMP" ] && cp -a "$tls_snippet.bak-$STAMP" "$tls_snippet"
    echo "nginx refused the new config; the previous one is back" >&2
    false
  fi
  rm -f "$tls_snippet.bak-$STAMP"
  systemctl reload nginx
  trap - ERR
  rm -rf frontend/dist.old

  log "Restarting (migrations run at start-up)"
  systemctl restart vaultx
  for _ in $(seq 1 30); do
    if curl -fsS http://127.0.0.1:8000/health/ready >/dev/null 2>&1; then
      seal_backup "$BACKUP_DIR/vaultx-$STAMP.dump" "$BACKUP_DIR/vaultx-$STAMP.env"
      log "Done: Vault-X runs on $(git rev-parse --short HEAD)"
      exit 0
    fi
    sleep 2
  done
  journalctl -u vaultx -n 60 --no-pager || true
  cat >&2 <<MSG

  Vault-X does not come up. To go back (see docs/backup.md):
    systemctl stop vaultx
    cd $APP_DIR && git checkout <the previous branch or commit above>
    runuser -u postgres -- pg_dump -Fc $DB_NAME > $BACKUP_DIR/vaultx-$STAMP-na.dump   # how it is now
    runuser -u postgres -- dropdb --force $DB_NAME
    runuser -u postgres -- createdb -O vaultx -E UTF8 -T template0 $DB_NAME
    runuser -u postgres -- pg_restore -d $DB_NAME $BACKUP_DIR/vaultx-$STAMP.dump
    systemctl start vaultx
MSG
  exit 1
}

main "$@"
