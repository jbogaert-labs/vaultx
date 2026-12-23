# Backup and restore

Everything Vault-X stores is in two places:

- **The PostgreSQL database**: users, organizations, catalog, audit log, the encrypted vault,
  notes and their attachments. Attachments can make the database large (by default up to 1 GB per
  user).
- **`VAULTX_SECRET_KEY`** (in `/etc/vaultx/vaultx.env` or `docker/.env`). With it Vault-X encrypts a
  few secrets of its own (Integrations, NPM passwords, client secrets of auto-login, the bind
  password of the LDAP outpost, authenticator apps and API keys of vaults) and signs short-lived
  tokens. A database without that key can be restored: accounts, vaults, sessions and the Bitwarden
  apps simply work, but you fill in those secrets again; see
  [A different `VAULTX_SECRET_KEY`](#a-different-vaultx_secret_key).

Vault and notes are end-to-end encrypted with every user's master password. A backup therefore
never contains plain text, and without that master password nobody can open it, not even you.

In addition, Vault-X exports the config of NPM and Authentik to JSON every night (without secrets),
in the same database: see [config-export.md](config-export.md).

Keep backups and the env file on another machine than the container (e.g. Proxmox Backup Server or
a NAS) and test now and then whether restoring works.

## Debian container

### Automatically every night

```bash
cp /opt/vaultx/deploy/debian/vaultx-backup.service /opt/vaultx/deploy/debian/vaultx-backup.timer /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now vaultx-backup.timer
systemctl start vaultx-backup.service     # a first backup right away
ls -l /var/backups/vaultx
```

`deploy/debian/backup.sh` writes `vaultx-<time>.dump` (`pg_dump -Fc`) and `vaultx-<time>.env` to
`/var/backups/vaultx` (readable by root only) and keeps the last 14. Another folder or count: set
`VAULTX_BACKUP_DIR` or `VAULTX_BACKUP_KEEP` with `systemctl edit vaultx-backup.service`
(`[Service]` + `Environment=VAULTX_BACKUP_KEEP=30`).

The script dumps the database Vault-X itself uses. With PostgreSQL on this machine it connects as the
`postgres` user; with another address in `VAULTX_DATABASE_URL` (a cluster, a separate database server) it
connects there with the account of Vault-X, and refuses a server that is not the primary.

`deploy/debian/update.sh` also makes a backup in the same folder before every update.

### Encrypting the backups

Without encryption the dump and the copy of `vaultx.env` lie side by side. The env file holds
`VAULTX_SECRET_KEY`, so whoever gets one backup set (an off-site copy, a NAS share, a snapshot) can
open every secret the server keeps sealed: the Authentik and NPM tokens, the LDAP password and the
second-step secrets of the Vault-X login. Vault items stay end-to-end encrypted. The script warns on
every run while this is the case.

Encrypt with [age](https://age-encryption.org) to a key whose private half is **not** on the server:

```bash
apt install age
age-keygen -o vaultx-backup.key      # on your own machine; keep this file safe (password manager)
# copy only the public key (age1...) to the server:
systemctl edit vaultx-backup.service
#   [Service]
#   Environment=VAULTX_BACKUP_AGE_RECIPIENTS=age1...
```

The backups are then `vaultx-<time>.dump.age` and `vaultx-<time>.env.age`; no plain copy is
written. `vaultx-verify-backup.timer` cannot open them without the key and reports *skipped*; check a
backup on your own machine instead, or point `VAULTX_BACKUP_AGE_IDENTITY` at a key file if you accept
the key on the server. To restore: `age -d -i vaultx-backup.key vaultx-<time>.dump.age > vaultx.dump`
(the same for the env file), then follow the steps below.

Treat the copy of `vaultx.env` as just as sensitive as the dump: with `VAULTX_SECRET_KEY` it opens
everything the server keeps sealed.

The backup that `update.sh` and the self-update make just before an update is the way back if the
update fails, so it is a plain dump while the update runs. With `VAULTX_BACKUP_AGE_RECIPIENTS` set
(in this environment, on `vaultx-backup.service` as above, or in `vaultx.env`) it is encrypted the
same way as soon as the update succeeded or was rolled back; only when even the rollback fails does
it stay plain, for the manual restore. Without `age` installed, the update refuses to start. The
nightly rotation keeps the newest `VAULTX_BACKUP_KEEP` backups, encrypted and plain together, so
plain files from before you turned encryption on are gone after that many nights.

### Restoring

```bash
systemctl stop vaultx
runuser -u postgres -- dropdb vaultx
runuser -u postgres -- createdb -O vaultx -E UTF8 -T template0 vaultx
runuser -u postgres -- pg_restore -d vaultx --no-owner --role=vaultx /var/backups/vaultx/vaultx-<time>.dump
install -m 640 -g vaultx /var/backups/vaultx/vaultx-<time>.env /etc/vaultx/vaultx.env   # if the config is gone
systemctl start vaultx && curl -s http://127.0.0.1:8000/health/ready
set -a; . /etc/vaultx/vaultx.env; set +a; cd /opt/vaultx/backend
/opt/vaultx/venv/bin/python -m app.cli vault-resync      # the apps fetch every vault again
```

The last command is needed because the Bitwarden apps only fetch a vault that is newer than what they have.
After a restore it is older, so they could keep showing items as they were before it.

If you restore a backup of an older version on newer code, Vault-X migrates further on start.
Restoring a backup of newer code on older code does not work: restore the code first
(`git checkout` of the commit that `update.sh` showed).

### Checking whether a backup can be restored

A dump that cannot be restored is not a backup. `verify-backup` restores it into a **separate**
database on the same PostgreSQL server and checks it. The live database stays untouched; it refuses
to restore into a database whose name does not start with `vaultx_verify`.

Once, as root on the node with PostgreSQL (an empty check database, so the Vault-X user needs no
extra rights):

```bash
runuser -u postgres -- createdb -O vaultx vaultx_verify
```

Then, as often as you like (e.g. after the nightly backup):

```bash
set -a; . /etc/vaultx/vaultx.env; set +a; cd /opt/vaultx/backend
/opt/vaultx/venv/bin/python -m app.cli verify-backup --into vaultx_verify --upgrade \
  "$(ls -1 /var/backups/vaultx/vaultx-*.dump | tail -n 1)"
```

Example output (in Dutch here; in English the same lines appear in English):

```text
OK      dump             vaultx-20261201-031500.dump: 4.2 MiB, database vaultx, gemaakt 01/12/2026 02:15 UTC
OK      terugzetten      Teruggezet in database vaultx_verify
OK      schema           Op de nieuwste migratie van deze code (0034)
OK      inhoud           3 gebruikers, 2 kluizen, 412 kluisitems, 9 bijlagen, 1 Sends, 57 notities, 830 links
OK      versleuteling    Alles wat end-to-end versleuteld hoort, is versleuteld (20 onderdelen: kluis, notities, ...)
OK      geheime sleutel  De huidige VAULTX_SECRET_KEY opent alle 7 geheimen in de dump
OK      migraties        Migraties van deze code lopen zonder fout op de teruggezette data
```

- **ERROR** (exit code 1): the dump is unreadable, cannot be restored, contains something
  unencrypted, or the current `VAULTX_SECRET_KEY` opens none of the secrets in the dump (then
  restore the `.env` of the same night). *encryption* checks everything that should be end-to-end
  encrypted: vault items (name, notes, username, password, TOTP) and their versions, vault keys,
  folders, attachments, notes with versions and attachments, the Configs vault, Sends, the Vault-X
  profile, emergency access, organization keys, collections, unlock with Authentik and log in with
  device. Every value must be an EncString, and a file must start with the Bitwarden type; the
  message names per part how many rows are wrong, never a value.
- **ERROR** `bron`: the dump is recent but its data is not, compared with the audit log of the live
  database: the backup copies a server that Vault-X no longer uses.
- **ATTENTION**: the dump is older than 48 hours (`--max-age-hours`), or newer than this code; or part
  of the secrets does not open with the current key (they then do not open on the server either:
  see [A different `VAULTX_SECRET_KEY`](#a-different-vaultx_secret_key)).
- `--upgrade` also runs this code's migrations on the copy: that way you know before an update that
  they work on your real data. `--json` gives the same as an object, for a ClusterForge task.
- Without `--into` it creates a temporary database `vaultx_verify_<time>` itself and drops it
  afterwards; that needs `CREATEDB` for the Vault-X database user. `--keep` leaves it in place.
- The `pg_restore` on the node must be at least the server's version (Debian 13: 17).

Automatically every night, after the backup (04:30, on the node with the backups):

```bash
cp /opt/vaultx/deploy/debian/vaultx-verify-backup.service /opt/vaultx/deploy/debian/vaultx-verify-backup.timer /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now vaultx-verify-backup.timer
systemctl start vaultx-verify-backup.service && journalctl -u vaultx-verify-backup -n 20
```

A failed check shows up with `systemctl --failed` or `journalctl -u vaultx-verify-backup`.

### Is there a backup?

*System status* (check **back-up**, also `python -m app.cli doctor --only back-up`) shows when the last nightly
backup succeeded and when it was last checked. It turns to attention when the last one failed, when there was
none in two days or when the check could not restore it. A check that was skipped because the backup is
encrypted is shown as skipped, not as succeeded. Every run is in the audit log (`backup.run`,
`backup.verify`). Without ClusterForge (`VAULTX_NTFY_INFRA=true`) a failed backup also goes to
[ntfy](ntfy.md).

Does another tool make the backup, let it report too:

```bash
cd /opt/vaultx/backend
/opt/vaultx/venv/bin/python -m app.cli backup-report backup ok --env-file /etc/vaultx/vaultx.env    # or: failed
```

## Docker Compose

```bash
docker compose -f docker/docker-compose.yml exec -T db pg_dump -U vaultx -Fc vaultx > vaultx-$(date +%F).dump
cp docker/.env vaultx-$(date +%F).env
```

Automatically every night, on the Docker host: save this as `/usr/local/bin/vaultx-backup` (`chmod 700`), fill
in the two folders, and add `15 3 * * * root /usr/local/bin/vaultx-backup` to `/etc/cron.d/vaultx-backup`.

```bash
#!/usr/bin/env bash
set -euo pipefail
APP=/opt/vaultx-docker; DIR=/var/backups/vaultx; KEEP=14
dc() { docker compose -f "$APP/docker/docker-compose.yml" "$@"; }
name="$DIR/vaultx-$(date +%Y%m%d-%H%M%S)"
result=failed
trap 'rm -f "$name.dump.part"; dc exec -T backend python -m app.cli backup-report backup "$result" || true' EXIT
umask 077; mkdir -p "$DIR"
dc exec -T db pg_dump -U vaultx -Fc vaultx > "$name.dump.part"
mv "$name.dump.part" "$name.dump"
cp "$APP/docker/.env" "$name.env"
result=ok
ls -1 "$DIR"/vaultx-*.dump | sort -r | tail -n +$((KEEP + 1)) | while read -r old; do rm -f "$old" "${old%.dump}.env"; done
```

Copy the folder to another machine too.

Restoring:

```bash
docker compose -f docker/docker-compose.yml stop backend
docker compose -f docker/docker-compose.yml exec -T db dropdb -U vaultx vaultx
docker compose -f docker/docker-compose.yml exec -T db createdb -U vaultx -E UTF8 -T template0 vaultx
docker compose -f docker/docker-compose.yml exec -T db pg_restore -U vaultx -d vaultx < vaultx-<date>.dump
docker compose -f docker/docker-compose.yml start backend
docker compose -f docker/docker-compose.yml exec backend python -m app.cli vault-resync
```

## A different `VAULTX_SECRET_KEY`

This happens when you restore a database without the env file of the same night, when you
deliberately choose a new key (e.g. after a leak), or when one node has a different key than the
others. The `geheime-sleutel` check of `python -m app.cli doctor` (and *System status*) then says
per kind how many secrets do not open, and what to do. If you still have the old key, put it back on
every node: everything then works as before and nothing is lost.

**Keeps working**, because it is stored as a hash or end-to-end encrypted in the database, not with
the server's key:

- accounts, Vault-X passwords and master passwords, the vaults (including shared vaults and
  emergency access), notes and attachments;
- signed-in sessions in the web app, and unlock with Authentik in the Invuller;
- the Bitwarden apps: their access token is signed with the key and gets refused, after which they
  refresh it themselves with their refresh token. Nobody has to sign in again;
- remembered devices (*remember 2FA*), recovery codes, security keys and passkeys, and the dashboard
  API keys (`vxk_...`);
- the audit log and the daily check of the audit chain.

**Fill in again**, because Vault-X encrypted or signed it itself with the key:

| What | What you do |
| --- | --- |
| Values in *Integrations* (Authentik token, ntfy, passphrase of Sync with HomeCloud-X, push relay, ...) | Fill in again. Until then the env variable applies; the page shows them as *unreadable*. |
| Password of an NPM connection | Fill in again on the connection (`doctor`: ERROR on `npm <connection>`). |
| Client secret of an auto-login | Remove that login and set it up again. |
| Bind password of the LDAP outpost | Remove the outpost and set it up again (SSO migration). Until then LDAP login only works with the username. |
| Authenticator app of a vault | Sign in with the recovery code (it turns off the second step) and link the app again, or `python -m app.cli reset-vault-2fa <e-mail>`. |
| Authenticator app of a Vault-X login | Sign in with the recovery code or a security key, or `python -m app.cli reset-login-2fa <user>`. |
| API key of a vault (`bw login --apikey`) | *Renew* in the web vault and put the new key in your script. |
| Password of a Send | Edit the Send and set the password again (or remove it). |

A download link of an attachment or a Send file that was just open, and a sign-in that was in
progress (via Authentik or at the second step), you start again. Vault-X gives no internal error in
these cases: the Bitwarden apps and the login page say what is going on, and a code that Vault-X
cannot verify does not count as a failed attempt (from #350).
