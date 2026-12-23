#!/usr/bin/env bash
# Controleert de nieuwste back-up: terugzetten in de database vaultx_verify en nakijken
# (python -m app.cli verify-backup). Gestart door vaultx-verify-backup.timer na de nachtelijke
# back-up. Raakt de live database nooit. Zie docs/backup.md en docs/clusterforge.md.
set -euo pipefail
BACKUP_DIR=${VAULTX_BACKUP_DIR:-/var/backups/vaultx}
ENV_FILE=${VAULTX_ENV_FILE:-/etc/vaultx/vaultx.env}
APP_DIR=${VAULTX_APP_DIR:-/opt/vaultx}
INTO=${VAULTX_VERIFY_DB:-vaultx_verify}

# De namen bevatten de tijd, dus de laatste in alfabetische volgorde is de nieuwste.
name=$(find "$BACKUP_DIR" -maxdepth 1 \( -name 'vaultx-*.dump' -o -name 'vaultx-*.dump.age' \) -printf '%f\n' \
  2>/dev/null | sort | tail -n 1)
if [ -z "$name" ]; then
  echo "FOUT: geen back-up gevonden in $BACKUP_DIR" >&2
  exit 1
fi
latest="$BACKUP_DIR/$name"
if [ "${name%.age}" != "$name" ]; then
  # Versleutelde back-up (VAULTX_BACKUP_AGE_RECIPIENTS): enkel na te kijken met de privésleutel.
  identity=${VAULTX_BACKUP_AGE_IDENTITY:-}
  if [ -z "$identity" ] || [ ! -r "$identity" ]; then
    echo "OVERGESLAGEN: $name is versleuteld; controleer hem op een machine met de age-sleutel" \
      "(of zet VAULTX_BACKUP_AGE_IDENTITY). Zie docs/backup.md."
    # Not the same as a check that succeeded: System status says so.
    (cd "$APP_DIR/backend" && timeout 60 "$APP_DIR/venv/bin/python" -m app.cli backup-report verify skipped \
      --env-file "$ENV_FILE" --file "$name") >/dev/null 2>&1 || true
    exit 0
  fi
  plain=$(mktemp "$BACKUP_DIR/.verify-XXXXXX.dump")
  trap 'rm -f -- "$plain"' EXIT
  age -d -i "$identity" -o "$plain" "$latest"
  chown postgres "$plain" 2>/dev/null || true
  latest=$plain
fi
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a
cd "$APP_DIR/backend"
"$APP_DIR/venv/bin/python" -m app.cli verify-backup --into "$INTO" --upgrade "$latest"
