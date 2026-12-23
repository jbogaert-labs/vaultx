#!/usr/bin/env bash
# Nachtelijke back-up van VaultX (database + config), gestart door vaultx-backup.timer.
# Bewaart de laatste VAULTX_BACKUP_KEEP (standaard 14) back-ups. Zie docs/backup.md.
#
# Which database: the one Vault-X itself uses (VAULTX_DATABASE_URL). If that is another machine or a shared
# address (cluster), pg_dump connects to it, so after a failover the backup follows the active database
# instead of copying an old one on this machine.
#
# VAULTX_BACKUP_AGE_RECIPIENTS: een publieke age-sleutel (age1...) of een bestand met zulke
# sleutels. Dan versleutelt dit script de dump en de kopie van vaultx.env met age (.age); de
# privésleutel hoort NIET op deze server. Zonder die variabele staan dump en env onversleuteld naast
# elkaar: wie die map heeft, heeft ook VAULTX_SECRET_KEY (security review VX-13).
set -euo pipefail
BACKUP_DIR=${VAULTX_BACKUP_DIR:-/var/backups/vaultx}
DB_NAME=${VAULTX_DB_NAME:-vaultx}
ENV_FILE=${VAULTX_ENV_FILE:-/etc/vaultx/vaultx.env}
KEEP=${VAULTX_BACKUP_KEEP:-14}
RECIPIENTS=${VAULTX_BACKUP_AGE_RECIPIENTS:-}
STAMP=$(date +%Y%m%d-%H%M%S)
APP_DIR=${VAULTX_APP_DIR:-/opt/vaultx}

# Whatever happens: no half files, and Vault-X hears how it went (System status, audit log, ntfy). Reporting
# never changes the outcome of the backup itself.
finish() {
  local code=$? result=ok
  trap - EXIT
  [ "$code" -eq 0 ] || result=failed
  rm -f -- "$BACKUP_DIR/vaultx-$STAMP.dump.part" "$BACKUP_DIR/vaultx-$STAMP.dump.age.part" || true
  if [ -x "$APP_DIR/venv/bin/python" ]; then
    (cd "$APP_DIR/backend" && timeout 60 "$APP_DIR/venv/bin/python" -m app.cli backup-report backup "$result" \
      --env-file "$ENV_FILE" --file "$(basename "${out:-}")") >/dev/null 2>&1 ||
      echo "LET OP: could not tell Vault-X that this backup is: $result" >&2
  fi
  exit "$code"
}
trap finish EXIT
trap 'exit 143' TERM INT

age_args=()
if [ -n "$RECIPIENTS" ]; then
  command -v age >/dev/null || { echo "FOUT: VAULTX_BACKUP_AGE_RECIPIENTS is gezet maar 'age' ontbreekt (apt install age)." >&2; exit 1; }
  if [ -f "$RECIPIENTS" ]; then age_args=(-R "$RECIPIENTS"); else age_args=(-r "$RECIPIENTS"); fi
fi

here=$(dirname "$(readlink -f "$0")")
db_env=$(python3 -I "$here/db-env.py" "$ENV_FILE")
dump() {
  if [ -z "$db_env" ]; then
    runuser -u postgres -- pg_dump -Fc "$DB_NAME"
    return
  fi
  (
    while IFS= read -r line; do export "${line?}"; done <<<"$db_env"
    # A standby can be behind, and a server that is no longer the primary stands still.
    if [ "$(psql -XAtc 'SELECT pg_is_in_recovery()')" != f ]; then
      echo "FOUT: $PGHOST is not the primary database server (or does not answer); no backup made." >&2
      exit 1
    fi
    pg_dump -Fc
  )
}

install -d -m 700 "$BACKUP_DIR"
umask 077
# What an earlier backup left behind when the machine stopped halfway.
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'vaultx-*.part' -mmin +1440 -delete || true
if [ ${#age_args[@]} -gt 0 ]; then
  dump | age "${age_args[@]}" > "$BACKUP_DIR/vaultx-$STAMP.dump.age.part"
  mv "$BACKUP_DIR/vaultx-$STAMP.dump.age.part" "$BACKUP_DIR/vaultx-$STAMP.dump.age"
  age "${age_args[@]}" < "$ENV_FILE" > "$BACKUP_DIR/vaultx-$STAMP.env.age"
  out="$BACKUP_DIR/vaultx-$STAMP.dump.age"
else
  dump > "$BACKUP_DIR/vaultx-$STAMP.dump.part"
  mv "$BACKUP_DIR/vaultx-$STAMP.dump.part" "$BACKUP_DIR/vaultx-$STAMP.dump"
  install -m 600 "$ENV_FILE" "$BACKUP_DIR/vaultx-$STAMP.env"
  out="$BACKUP_DIR/vaultx-$STAMP.dump"
  echo "LET OP: back-up onversleuteld (dump en geheime sleutel samen). Zet VAULTX_BACKUP_AGE_RECIPIENTS, zie docs/backup.md." >&2
fi
# Bewaar de nieuwste KEEP back-ups, over alle soorten samen: na het aan- of uitzetten van versleuteling
# verdwijnen de oude bestanden zo ook. De namen bevatten de tijd, dus sorteren op naam volstaat.
shopt -s nullglob
files=("$BACKUP_DIR"/vaultx-*.dump "$BACKUP_DIR"/vaultx-*.env "$BACKUP_DIR"/vaultx-*.dump.age "$BACKUP_DIR"/vaultx-*.env.age)
mapfile -t old < <(printf '%s\n' "${files[@]}" | sed -E 's/\.(dump|env)(\.age)?$//' | sort -ru | tail -n +"$((KEEP + 1))")
for base in "${old[@]}"; do
  rm -f -- "$base.dump" "$base.env" "$base.dump.age" "$base.env.age"
done
echo "back-up klaar: $out"
