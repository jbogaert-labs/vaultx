# Managing Vault-X with ClusterForge

One place for the day-to-day management of Vault-X as a ClusterForge cluster: updating, rolling back,
checking a backup and restoring it. The details are in the linked documents.

## Layout

| What | Where |
|---|---|
| Nodes | `vaultx`, `vaultx2`, `vaultx3` on 192.168.1.157, .158, .159 |
| VIP (upstream in NPM) | 192.168.1.160, port 80 |
| PostgreSQL (shared) | 192.168.1.161:5432, on node 157 |
| Service on every node | `cf-vaultx.service` (`vaultx.service` is disabled, that is normal) |
| Nightly backup | around 03:15, see below |

**Which node makes the nightly backup?** That depends on how the cluster was installed:

- **The Vault-X template of ClusterForge**: `cf-vaultx-backup.timer` runs on every node, and only the node that
  holds the database VIP at that moment makes the dump, in `/var/backups/cf-vaultx`. After a database
  failover the backup moves along by itself. Look on every node: older dumps stay where they were made.
- **The timer of Vault-X itself** (`vaultx-backup.timer`, here on node 157, in `/var/backups/vaultx`): the script
  dumps the database in `VAULTX_DATABASE_URL`, so also over the VIP when the database has moved to another
  node. It refuses a server that is not the primary. If node 157 itself is gone there is no backup: enable
  the timer on a second node if you want one there too.

Check with `systemctl list-timers '*backup*'` on every node, and leave one of the two on. The paths below are
those of the second kind; with the template, read `/var/backups/cf-vaultx`.

The commands below use the paths of the Vault-X template: code in `/opt/vaultx`, venv in
`/opt/vaultx/venv`, settings in `/etc/vaultx/vaultx.env`. If they differ on a node,
`systemctl cat cf-vaultx` shows the right ones. All commands as root.

Shorthand for every command with the app (`doctor`, `verify-backup`, `audit-prune`, ...):

```bash
set -a; . /etc/vaultx/vaultx.env; set +a; cd /opt/vaultx/backend
alias vx='/opt/vaultx/venv/bin/python -m app.cli'
```

## Updating

1. **Preflight, before every update**: ask Vault-X what the new commit brings. Through the API, without
   SSH (ClusterForge can do this itself before *Apply*), or on a node with `vx preflight`; how is
   described under [Preflight](#preflight-what-does-the-new-commit-bring). Nothing changes. Read the
   answer like this:

   | In the answer | Means | Do |
   |---|---|---|
   | everything `false`, `migrations.added` empty | code only | just update; rolling back = putting the previous commit back |
   | `migrations.added` not empty | new migrations; the first node that starts runs them under the lock | step 4 (fresh dump) is then required. Note `current.migrations`: that is the migration to go back to |
   | `pip_install: true` | different Python packages (`requirements.added`, `changed`, `removed`) | the update must run `pip install -r backend/requirements.txt` in the venv of **every** node. If the ClusterForge template does not do that when rebuilding, `cf-vaultx` does not start on the new code (`ModuleNotFoundError` in `journalctl -u cf-vaultx`): then run `/opt/vaultx/venv/bin/pip install -r /opt/vaultx/backend/requirements.txt && systemctl restart cf-vaultx` per node. Step 3 fails in that case too: skip it. Afterwards `doctor --only pakketten` says per node whether the venv is right |
   | `downgrade: true` | the commit is **older** than what is running; its code does not know the migrations in `migrations.removed` | usually a wrong commit: stop and check *Vault-X version*. If you really want to go back, follow [Rolling back](#rolling-back): first the schema back (or the dump), only then the old commit. Otherwise Vault-X refuses all changes |
   | `database.matches_current: false` | the database is not at the migration of the code that runs now | a previous update ran halfway, or a node still runs old code: first `vx doctor` on every node and fix that. If `matches_target` is already `true`, this update has already (partly) happened |
   | `migration_seconds` (since #345), and `scans` per migration | roughly how long the new migrations take: a migration that goes through every row of a table (e.g. 0068, the index over the text of links) says so, and the preflight counts those rows | nothing, but plan for it: that is how long the first node is busy after the update before it answers; the others wait for the lock. From 10 seconds it is also in the notes |
   | `changelog.added` with `action: true` | a new PR says something about the update (column *On update* of [CHANGELOG.md](../CHANGELOG.md), in `on_update`); `kind: doen` = something must be done, `kind: weten` = explanation only (since #270) | step 2. The text version shows this at the bottom, under *On update* |

2. **What must happen *On update*** (e.g. a setting, an nginx line or a new
   version of the extension): the preflight shows the PRs that come with it with their *On update* column
   from [CHANGELOG.md](../CHANGELOG.md) (`changelog.added`; `action: false` = nothing to do). Do what
   it says, before or after the update as the text says. Without `changelog` in the answer (a
   bundle without `CHANGELOG.md`): look in CHANGELOG.md yourself.
3. **Check last night's backup with the migrations of the new version** (optional, but
   then you know in advance that the update works on your real data). On the node with the backups, with the
   code of the *new* version in a temporary folder (from the repository that has that commit):

   ```bash
   git -C /tmp clone -q https://github.com/jbogaert-labs/vaultx vaultx-nieuw && git -C /tmp/vaultx-nieuw checkout -q <commit>
   cd /tmp/vaultx-nieuw/backend && /opt/vaultx/venv/bin/python -m app.cli verify-backup --into vaultx_verify --upgrade \
     "$(ls -1 /var/backups/vaultx/vaultx-*.dump | tail -n 1)"
   ```

   New Python packages in that version (`pip_install: true`)? Then this fails with a
   `ModuleNotFoundError`; skip the step or use the nightly check after the update.
4. **Fresh dump right before the update** (your way back if there is a migration), on node 157:

   ```bash
   runuser -u postgres -- pg_dump -Fc vaultx > /var/backups/vaultx/vaultx-$(date +%Y%m%d-%H%M%S).dump
   ```

5. **ClusterForge**: open the cluster *vaultx* > **Change** > set *Vault-X version* to the
   **merge commit** (not `main`: ClusterForge only rebuilds when the value changes) >
   **Apply**. ClusterForge rebuilds node by node, sets the nginx config and runs the
   migrations under a lock (only one node at a time).
6. **Check**, on every node or through the API (see [bewaking.md](bewaking.md#after-an-update-doctor)):

   ```bash
   vx doctor
   curl -fsS http://192.168.1.157/health/ready; curl -fsS http://192.168.1.158/health/ready; curl -fsS http://192.168.1.159/health/ready
   ```

   Expect `OK` everywhere and `"migrations": "ok"`. The `nodes` check says whether every node runs the same
   commit (and whether the service restarted here); a node that lags behind shows as *ATTENTION*,
   also on the dashboard. Then *Sync* in the Bitwarden extension.

**During** the update, old and new nodes briefly run side by side. A node with old code sees
that the schema is already newer and then refuses changes with "Vault-X is being updated" (503, the
apps retry); reading, signing in and sync keep working. See
[bewaking.md](bewaking.md#writing-during-a-rolling-update).

### Preflight: what does the new commit bring?

Before you change *Vault-X version*, on one node (or by ClusterForge itself):

```
git -C /opt/vaultx fetch origin && git -C /opt/vaultx worktree add /tmp/vaultx-nieuw <commit>
cd /opt/vaultx/backend && set -a && . /etc/vaultx/vaultx.env && set +a
/opt/vaultx/venv/bin/python -m app.cli preflight /tmp/vaultx-nieuw      # or --json
git -C /opt/vaultx worktree remove /tmp/vaultx-nieuw
```

Also works with an unpacked tarball of that commit instead of a worktree. You see the new
migrations (with description), new or changed lines in `backend/requirements.txt` (then
`pip install` is part of the update, e.g. `asyncssh[bcrypt]`), a warning if it goes back to older
code, and at the bottom **On update**: the PRs that come with it according to `CHANGELOG.md` and what
you must do for each (the rest is on one line *Nothing to do for …*). `--json` follows [`contract/preflight.schema.json`](contract/preflight.schema.json).

**How long does the update take?** (from a node with #345) A migration that reads or rewrites every row of a table
says so itself (`preflight_scans` in the migration file), and the preflight counts those
rows in the node's database. Under the migration it then says, for example:

```text
  + migration 0068: Search in saved pages in Links (backlog 206)
      builds an index over the text of 12,345 links: count on about 50 seconds
* The new migrations go through large tables: count on about 50 seconds for the first node that starts (the other nodes wait until it is done).
```

It is a cautious estimate (measured on a fast machine, divided by three). A very large
table (more than a million rows) is not counted by the preflight: then the number says *about*,
according to PostgreSQL's statistics. Without a database it says *not counted*.

**Why don't I see *On update*?** The preflight is code of the Vault-X that is **now** on the node
(`/opt/vaultx`); the new commit is only read. So a new part of the preflight
itself only shows at the update after the update that brought it in. *On update* came with #248
(merge commit `8da8021`): if the node runs an older commit, the output stops after the migrations and
`pip`, also through the API. Then compare the two `CHANGELOG.md` files yourself; the new rows are exactly
what *On update* would show (last column = what you must do):

```
diff /opt/vaultx/CHANGELOG.md /tmp/vaultx-nieuw/CHANGELOG.md | grep '^> | #'
```

From a node with `8da8021` or newer the preflight shows it itself, for example from `8da8021`
to a commit with #256 to #263:

```text
Now:    Vault-X 0.7.0, migration 0056
Later:  Vault-X 0.7.0, migration 0057
  + migration 0057: Nodes: which commit the service runs on every Vault-X node (doctor and dashboard)
* 1 new migration(s): the first node that starts runs them under the lock; old nodes keep working (database 'ahead').
* 2 PR(s) ask for something on update (#262, #258): see On update (changelog.added).
On update (CHANGELOG.md, 8 new PR(s)):
  #262 Do all nodes run the same version?, migration 0057
      -> nothing. The nodes report themselves after the restart; from the next update on vx doctor (or --only nodes) sees a node that lags behind
  #258 ntfy notification on a full export
      -> nothing (on by default)
  Nothing to do for #263, #261, #260, #259, #257, #256.
```

A PR with more than just "nothing" in *On update* is listed separately, also when it is an explanation
("nothing (on by default)"): read those lines, the rest is together on the last line. From a
node with #270 the preflight splits those lines into **To do** (something must be done) and **Good to
know (nothing to do)** (the column starts with "nothing" or "none" and adds something), and in `--json`
every row has `kind`: `doen`, `weten` or `niets` (`action` stays `true` for everything except
`niets`). The same update as above then looks like this:

```text
* 1 new migration(s): the first node that starts runs them under the lock; old nodes keep working (database 'ahead').
* 2 PR(s) with explanation, but nothing to do (#262, #258): see On update.
On update (CHANGELOG.md, 8 new PR(s)):
  Good to know (nothing to do):
  #262 Do all nodes run the same version?, migration 0057
      -> nothing. The nodes report themselves after the restart; from the next update on vx doctor (or --only nodes) sees a node that lags behind
  #258 ntfy notification on a full export
      -> nothing (on by default)
  Nothing to do for #263, #261, #260, #259, #257, #256.
```

If you write a row in `CHANGELOG.md` yourself: only start *On update* with "nothing" if there really is nothing
to do (an explanation may follow); if something must happen, put that first. The same applies to
`vx doctor` as to the preflight: a new check such as `nodes` (#262) only runs once the
code that brought it in is on the node.
The same version on all nodes: `GET /health/ready` gives `version`, `migrations` and
`commit` per node (from the git checkout in `/opt/vaultx`, or `VAULTX_COMMIT` if ClusterForge places the code without
`.git`). After an update, `commit` on every node should start with the commit from *Vault-X
version*.

**Without SSH, through the API** (for ClusterForge): send a small tarball of the new commit to
a node, with an API key of an instance administrator. The migrations are read, not
run; the answer is the same JSON object as `preflight --json` (422 if it is not a
Vault-X bundle).

```
git -C /path/to/vaultx archive <commit> CHANGELOG.md backend/requirements.txt backend/app/__init__.py \
    backend/alembic/versions | gzip > /tmp/preflight.tar.gz
curl -fsS -X POST -H "Authorization: Bearer vxk_..." -H "Content-Type: application/gzip" \
    --data-binary @/tmp/preflight.tar.gz https://vaultx.example.com/api/v1/health/preflight \
  | jq '{pip_install, downgrade, migrations: [.migrations.added[].id], database, notes,
         on_update: [.changelog.added[]? | select(.action) | {pr, title, kind, on_update}]}'
```

Without `CHANGELOG.md` in the bundle, `changelog` is missing from the answer (the rest stays the same).

A full `git archive` (with or without `--prefix`) also works, up to 50 MB; then mind
`client_max_body_size` in nginx (1 MB by default); the small tarball above stays under it.

## Rolling back

**Without a migration** in the PRs since the previous version: set *Vault-X version* in ClusterForge back
to the previous commit and apply. Done.

**With a migration**: old code on a newer schema refuses all changes (see above). Two
ways, pick one:

- **Put the schema back** (you keep all data from after the update). On one node, *before* you set the version
  back, with the new code that is still there:

  ```bash
  cd /opt/vaultx/backend && /opt/vaultx/venv/bin/alembic downgrade <migration of the previous version>
  ```

  You find the migration of the previous version in [CHANGELOG.md](../CHANGELOG.md) (e.g. `0034`). Then
  set the previous commit in ClusterForge and apply. Downgrades remove the tables and
  columns of the new features (e.g. emergency access), with their content. CI rolls the last ten
  migrations back and forward again with a row in every table (`tests/test_migration_rollback.py`): the rest
  of your data stays, and updating again after such a downgrade works.
- **Restore the dump from right before the update** (everything after that dump is gone): see below, with the
  dump from step 4 of *Updating*, and set the previous commit in ClusterForge.

## Checking a backup

Every night at 04:30 node 157 restores the newest dump into the separate database `vaultx_verify` and
checks it (one-time setup: [backup.md](backup.md#checking-whether-a-backup-can-be-restored)).
By hand:

```bash
vx verify-backup --into vaultx_verify --upgrade "$(ls -1 /var/backups/vaultx/vaultx-*.dump | tail -n 1)"
```

The live database is never touched (only the ntfy notification state and an audit entry, `backup.verify`). With the
*Notifications (ntfy)* plugin you get a notification when the check fails, and *Resolved* when it
succeeds again.

## Notifications (ntfy)

ClusterForge sets in `/etc/vaultx/vaultx.env` of every node (see [ntfy.md](ntfy.md)):

```bash
NTFY_URL=http://192.168.1.109
NTFY_TOKEN=<write token of app-vaultx, only in ClusterForge>
NTFY_TOPIC=vaultx
```

Empty token = notifications off. After the update: `vx ntfy-test` on one node, and `vx doctor --only ntfy`.

## Restoring a backup

Only when the live database is really broken or gone. Everything after the dump is lost, also items you
created since then. The Bitwarden apps only follow after step 6.

1. **Check the dump first** with `vx verify-backup ...` (above): everything `OK`?
2. **Stop Vault-X on all three nodes** (in ClusterForge, or on every node
   `systemctl stop cf-vaultx`). That way nobody writes during the restore.
3. **On node 157**:

   ```bash
   runuser -u postgres -- pg_dump -Fc vaultx > /root/vaultx-before-restore-$(date +%F-%H%M).dump   # safety net
   runuser -u postgres -- dropdb vaultx
   runuser -u postgres -- createdb -O vaultx -E UTF8 -T template0 vaultx
   runuser -u postgres -- pg_restore -d vaultx --no-owner --role=vaultx /var/backups/vaultx/vaultx-<time>.dump
   ```

   If your cluster uses another database or role name, replace `vaultx` (see
   `VAULTX_DATABASE_URL` in `/etc/vaultx/vaultx.env`).
4. **`VAULTX_SECRET_KEY`** must be the same as when the dump was made (the `.env` of that night
   is next to it in `/var/backups/vaultx`). `verify-backup` says whether it fits.
5. **Start the nodes one by one** and check with `vx doctor` and `/health/ready`. A dump of an
   older version migrates further by itself on start.
6. **On one node: `vx vault-resync`**. The apps only fetch a vault that is newer than what they have, and after
   a restore it is older: without this step they can keep showing the state from before it.

## Directly on the VIP: https and headers (security bundle 13/12)

NPM talks to the VIP over `http://<VIP>:80` and sets TLS, HSTS and the headers for the
public name itself. Whoever opens the VIP **directly** (the LAN IP, e.g. for emergency access on
`https://<VIP>/login?lokaal=1`) gets those from the ClusterForge nginx template.

**General = ClusterForge** (rule of 14/12): HSTS, the TLS settings (protocols,
cipher order, OCSP/CRL, certificate), ports and firewall are set centrally by ClusterForge for all
apps. Vault-X sends **no HSTS** itself (not over https on the node either): with the header of the
template or NPM on top, the browser would otherwise get two. If the HSTS lines of 13/12 (`map $scheme
$vaultx_hsts` and `add_header Strict-Transport-Security $vaultx_hsts`) are still in the template for Vault-X,
remove them; the central HSTS header is enough.

What is specific to Vault-X belongs in the template as in `deploy/debian/nginx-vaultx.conf`:

```nginx
# At http level, next to the map $vaultx_proto:
map "$scheme $http_x_forwarded_proto$http_x_forwarded_for $request_method $request_uri" $vaultx_http_page {
    default 0;
    "~^http  (?:GET|HEAD) /(?!(?:api|identity|health|icons|notifications)(?:[/?]|$))" 1;
}

# In the server block of port 80 (and 443, if it is the same block):
if ($vaultx_http_page) {
    return 301 https://$host$request_uri;
}

# In the server block: no compression on the web app page and the API (BREACH, pentest 14/12).
gzip off;
# In location /assets/ (static files, without secrets):
gzip on;
gzip_vary on;
gzip_types text/css application/javascript image/svg+xml application/wasm application/json;

# In location /, next to the add_header lines already there (and "no-cache, no-transform" instead
# of "no-cache", so a proxy in front does not compress the page either):
charset utf-8;
add_header Permissions-Policy "accelerometer=(), camera=(), display-capture=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), midi=(), payment=(), usb=()" always;
```

- **Redirecting to https** only happens for a web app page opened directly over
  http (no `X-Forwarded-Proto` or `-For`; NPM always sends those), with GET or HEAD. The API,
  `/identity`, `/health`, `/icons` and `/notifications` never redirect. If the
  keepalived or ClusterForge health check uses `/` instead of `/health/ready`, it now gets
  a 301: point it at `/health/ready`.
- **HSTS** is set by NPM for the public name (SSL tab, *HSTS Enabled*) and centrally by ClusterForge on the
  VIP, never by Vault-X itself. A browser ignores HSTS on an IP address and over a self-signed
  certificate, so emergency access via the IP keeps working.
- **Compression (BREACH)**: never compress the web app page and the API, only `/assets/`. Vault-X
  itself only compresses the end-to-end encrypted lists (sync, items, notes) and sets
  `Cache-Control: no-store, no-transform` on every other answer, so Cloudflare does not compress them either.
  If the template turns compression off for all apps, that is fine too.
- **security.txt** (`/.well-known/security.txt`) is in the build (`frontend/dist`), so `location /`
  already serves it. Do not block `/.well-known/` (e.g. with a `location ~ /\.` that refuses
  everything with a dot).
- **The self-signed certificate** on 443 is for emergency access. NPM uses port 80. If you restrict
  the ports on the VIP, allow 80 for NPM and the health checks, and 443 for NPM and your
  management LAN; otherwise `https://<VIP>/login?lokaal=1` no longer works when NPM or Authentik is down.
  First check the nginx access log on the nodes for who still uses the VIP directly (e.g. a
  dashboard on `/api/v1/stats` or Uptime Kuma).
- **PostgreSQL config** (`/etc/postgresql/*/main/*.conf`) at `640`: Vault-X does not read those files
  (the app connects through `VAULTX_DATABASE_URL`, the backup runs `pg_dump` as `postgres`).
  `/etc/vaultx/vaultx.env` should be `640 root:vaultx` (see [debian-ct.md](debian-ct.md)).

Checking, from a PC on the LAN:

```bash
curl -sI 'http://<VIP>/login?lokaal=1' | grep -i '^location'          # https://<VIP>/login?lokaal=1
curl -skI https://<VIP>/ | grep -ci 'strict-transport'                 # at most 1 (from the template)
curl -skI https://<VIP>/ | grep -i 'permissions-policy'
curl -sk -H 'Accept-Encoding: gzip' -D - -o /dev/null https://<VIP>/ | grep -ci content-encoding   # 0
curl -sk https://<VIP>/.well-known/security.txt                          # Contact: https://github.com/...
curl -s -o /dev/null -w '%{http_code}\n' http://<VIP>/health/ready      # 200, no 301
```

## When to do what

| You see | Means | Do |
|---|---|---|
| `cf-vaultx` does not start after an update, `ModuleNotFoundError` in the log | the new version has Python packages the venv lacks (preflight: `pip_install: true`) | `/opt/vaultx/venv/bin/pip install -r /opt/vaultx/backend/requirements.txt && systemctl restart cf-vaultx` on that node |
| "Vault-X is being updated" stays | a node still runs old code on a newer schema | update that node in ClusterForge, or roll back (see above) |
| `doctor`: **nodes ATTENTION**, nodes with another commit | the update was not applied on every node, or a service did not restart | have that node rebuilt in ClusterForge, or `systemctl restart cf-vaultx` on the node that lags behind |
| `doctor`: **migrations ERROR** | code newer than the schema, the migration did not run | check the ClusterForge log; `alembic upgrade head` on one node |
| `doctor`: **npm ... cannot be decrypted** | a different `VAULTX_SECRET_KEY` on this node | set the same key everywhere |
| `doctor`: **live sync ATTENTION**, `GET /notifications/hub 404` in the log | a proxy drops the WebSocket upgrade: no live sync for the apps | if NPM is right (no **npm … websockets** notice), add a `location /notifications/` to the nginx template with `proxy_http_version 1.1`, `proxy_set_header Upgrade $http_upgrade` and `Connection` as in `deploy/debian/nginx-vaultx.conf` |
| `doctor`: **proxy ATTENTION**, *Vault-X sees requests as http* | the nginx on the nodes does not trust `X-Forwarded-Proto` from NPM | in the nginx template the map `$vaultx_proto` and `proxy_set_header X-Forwarded-Proto $vaultx_proto` as in `deploy/debian/nginx-vaultx.conf`, and NPM's IP in `set_real_ip_from` |
| `doctor`: **proxy INFO**, *CSP reports nothing* or *Reporting-Endpoints* | what the browser blocks does not reach the audit | in the nginx template the CSP and `Reporting-Endpoints` of `location /` from `deploy/debian/nginx-vaultx.conf` |
| `verify-backup`: **secret key ERROR** | the dump belongs to another `VAULTX_SECRET_KEY` | keep the `.env` of the same night with the dump |
| `verify-backup`: **dump ATTENTION, older than 48 hours** | the nightly backup did not run | `systemctl status vaultx-backup.timer` on node 157 |
| *413* on an attachment or file Send | the node's nginx config does not allow such a large upload | in the nginx template the same `client_max_body_size 110m` for `/api/ciphers/.../attachment` and `/api/sends/<id>/file/` as in `deploy/debian/nginx-vaultx.conf` |
| *413* when the Invuller syncs a large bookmarks bar, or *504* on a new certificate | the node's nginx template is older than 0.9.9 | take over `location ~ ^/api/vaultx/(links/bar\|profile)(/\|$)`, `proxy_read_timeout 330s` of the general API location, the `error_log … crit` lines and `gzip_comp_level` from `deploy/debian/nginx-vaultx.conf` |
| Apps ask to sign in again after a restore | sessions from after the dump no longer exist | just sign in again |

## Apps from ClusterForge in your vault

ClusterForge knows all your self-hosted apps. If it passes that list to Vault-X, the
web vault (*My vault* > *Items* > **Check apps…**) shows which apps do not have a vault item yet:

- **Create item** opens a new login item with name and address already filled in; add the username,
  password (with the generator) and optionally the TOTP key. After that the
  [Invuller](invuller.md) fills in the app automatically.
- **No login** for apps without sign-in (a dashboard, a status page). You can undo it
  with **Has a login after all**. ClusterForge can also pass this itself (`"login": "none"`).
- An item counts if it has an address with the same host and port, the way the Invuller compares.
  That comparison happens in your browser: the server does not see your vault.

Apps from the catalogue (NPM connection) are listed too. Only an instance administrator
sees the ClusterForge apps.

**Passing it on from ClusterForge.** In Vault-X, create an API key on your account page (as
instance administrator) and let ClusterForge send the full list after every change, or every hour:

```bash
curl -fsS -X PUT https://vaultx.example.com/api/v1/inventory/clusterforge \
  -H "Authorization: Bearer vxk_..." -H "Content-Type: application/json" \
  -d '{"apps": [{"id": "grafana", "name": "Grafana", "url": "https://grafana.example.com", "group": "monitoring", "login": "app"},
                {"id": "homepage", "name": "Homepage", "url": "https://home.example.com", "login": "none"}]}'
```

The answer counts what was added, changed and removed (`added`, `updated`, `removed`). What is no longer
in the list disappears from Vault-X; your vault items stay. The schema is in
[`contract/clusterforge-inventory.schema.json`](contract/clusterforge-inventory.schema.json):
`id` (fixed key), `name`, `url` (http or https), optionally `group` and `login`
(`app`, `sso`, `none` or `unknown`). Never passwords. `GET` on the same address shows what Vault-X
last received; the audit has `inventory.clusterforge.sync` every time.

## See also

- [bewaking.md](bewaking.md): `doctor`, `/health/ready`, `/api/v1/health/details`, metrics
- [ntfy.md](ntfy.md): notifications to your phone
- [backup.md](backup.md): backup, restore and checking in detail
- [audit.md](audit.md): exporting the audit log and retention
- [accounts.md](accounts.md): account recovery when nobody can sign in any more
