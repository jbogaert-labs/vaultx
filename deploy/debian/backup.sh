#!/usr/bin/env bash
# Nachtelijke back-up van VaultX (database + config), gestart door vaultx-backup.timer.
# Bewaart de laatste VAULTX_BACKUP_KEEP (standaard 14) back-ups. Zie docs/backup.md.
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

age_args=()
if [ -n "$RECIPIENTS" ]; then
  command -v age >/dev/null || { echo "FOUT: VAULTX_BACKUP_AGE_RECIPIENTS is gezet maar 'age' ontbreekt (apt install age)." >&2; exit 1; }
  if [ -f "$RECIPIENTS" ]; then age_args=(-R "$RECIPIENTS"); else age_args=(-r "$RECIPIENTS"); fi
fi

install -d -m 700 "$BACKUP_DIR"
umask 077
if [ ${#age_args[@]} -gt 0 ]; then
  runuser -u postgres -- pg_dump -Fc "$DB_NAME" | age "${age_args[@]}" > "$BACKUP_DIR/vaultx-$STAMP.dump.age.part"
  mv "$BACKUP_DIR/vaultx-$STAMP.dump.age.part" "$BACKUP_DIR/vaultx-$STAMP.dump.age"
  age "${age_args[@]}" < "$ENV_FILE" > "$BACKUP_DIR/vaultx-$STAMP.env.age"
  out="$BACKUP_DIR/vaultx-$STAMP.dump.age"
else
  runuser -u postgres -- pg_dump -Fc "$DB_NAME" > "$BACKUP_DIR/vaultx-$STAMP.dump.part"
  mv "$BACKUP_DIR/vaultx-$STAMP.dump.part" "$BACKUP_DIR/vaultx-$STAMP.dump"
  install -m 600 "$ENV_FILE" "$BACKUP_DIR/vaultx-$STAMP.env"
  out="$BACKUP_DIR/vaultx-$STAMP.dump"
  echo "LET OP: back-up onversleuteld (dump en geheime sleutel samen). Zet VAULTX_BACKUP_AGE_RECIPIENTS, zie docs/backup.md." >&2
fi
# Oudste weg, per soort; de namen bevatten de tijd, dus sorteren op naam volstaat.
# Every kind, also the ones this run didn't write: after turning encryption on (or off) the old
# files rotate out too.
for ext in dump env dump.age env.age; do
  mapfile -t old < <(printf '%s\n' "$BACKUP_DIR"/vaultx-*."$ext" | sort -r | tail -n +"$((KEEP + 1))")
  [ "${#old[@]}" -eq 0 ] || rm -f -- "${old[@]}"
done
echo "back-up klaar: $out"
