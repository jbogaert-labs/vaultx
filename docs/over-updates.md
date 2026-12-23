# About & updates (plugin `over-updates`)

Admin > **About & updates** (only instance administrators) shows:

1. **This installation**: version, commit, build date (when the web interface was built, or
   `VAULTX_BUILD_DATE`), the node that answered and who updates this installation.
2. **Releases**: with *Check for updates* Vault-X asks GitHub which releases exist
   (`GET /repos/<owner>/<repo>/releases`), with their release notes. Without a click Vault-X asks
   nothing; no token, version or user is ever sent along. Remembered for an hour; GitHub down = *not
   checked*, never an error. After the check the top says *Running 0.9.5 · newest v0.9.6*.
3. **Update**, depending on who manages the installation (see below). Under every way there is also
   *Does Vault-X run in ClusterForge?*: the steps for ClusterForge and why you never update on a node
   itself there (the nodes would run different code on the same database).
4. **Support Vault-X**: two buttons, **💖 Sponsor on GitHub** and **☕ Buy me a coffee**, with one
   sentence of text ("Buy me a coffee if you want to keep receiving updates, new features and
   projects."). No pop-ups.
5. **Crash reports** (plugin `crashrapporten`, off by default): turn on, view, export and report as a
   bug on GitHub, see [crashrapporten.md](crashrapporten.md).
6. **Help**: the documentation, all releases, report a problem.

## Settings

Settings > Integrations > **About & updates** (encrypted in the database), env variables as fallback:

| Field | Env | Empty = |
|------|-----|--------|
| Releases on GitHub | `VAULTX_RELEASES_URL` | `VAULTX_UPDATES_REPO` |
| Documentation | `VAULTX_DOCS_URL` | the `docs/` folder of that repository on GitHub |
| GitHub Sponsors | `VAULTX_SPONSOR_URL` | the project's sponsor page (an empty env variable hides the button) |
| Buy me a coffee | `VAULTX_COFFEE_URL` | the project's page (an empty env variable hides the button) |

Only for the rollout (env): `VAULTX_MANAGED_BY`, `VAULTX_MANAGED_URL`, `VAULTX_SELFUPDATE_REQUEST_DIR`
(default `/var/lib/vaultx/selfupdate`), `VAULTX_SELFUPDATE_STATE_DIR` (default
`/var/lib/vaultx-selfupdate`).

## Who updates?

Vault-X chooses in this order:

| Mode | Recognised by | Button *Update*? |
|-------|-------------|-------------------|
| **Managed by ClusterForge** | `VAULTX_MANAGED_BY=clusterforge`, or `cf-vaultx.service` exists | No: warning *Don't update from here* and the exact ClusterForge steps with the commit of the newest release (or, without releases, the newest commit of `VAULTX_UPDATES_BRANCH`) |
| Own rollout | `VAULTX_MANAGED_BY=<name>` (e.g. `ansible`) | No |
| Docker | `/.dockerenv` | No: `docker compose pull && docker compose up -d` |
| Cluster | more than one active node | No |
| Self-update not set up yet | no `helper.json` | No: run `deploy/debian/update.sh` once |
| **Self-update** | `/var/lib/vaultx-selfupdate/helper.json` (set by `update.sh`) | Yes |

### What ClusterForge sets

`VAULTX_MANAGED_BY=clusterforge` in `/etc/vaultx/vaultx.env` (and optionally `VAULTX_MANAGED_URL` = the
cluster's page in ClusterForge, then Vault-X shows a link). Without that variable Vault-X still
recognises ClusterForge by `cf-vaultx.service`.

## Self-update (one node, without ClusterForge)

Vault-X runs as user `vaultx` and cannot change code, packages or the database as root itself. The
button only writes a request: the release tag, in `/var/lib/vaultx/selfupdate/request`. The helper
does the rest:

- `vaultx-selfupdate.path` (systemd) starts `vaultx-selfupdate.service` as soon as the request is
  there;
- that runs `deploy/debian/selfupdate.sh` as root:
  1. the tag must be a version number (`v1.2.3`), exist on the git origin of `/opt/vaultx` and be
     newer than what runs (no downgrade, no branch or loose commit);
  2. **copy of the config**: `vaultx.env`, the systemd unit and the nginx site;
  3. **update**: code to the tag, `pip install` only if `backend/requirements.txt` changes, build the
     frontend (the previous build is kept), renew the unit and nginx config;
     Then Vault-X stops for the **backup**: `pg_dump` to
     `/var/backups/vaultx/vaultx-<time>-voor-<tag>.dump`. Nothing that was saved during the build is missing;
  4. start (the service runs `alembic upgrade head`) and **health check**: `/health/ready` answers
     200 with the commit of the tag;
  5. if that fails, **automatically back**: `alembic downgrade` to the revision from before the update
     (with the new code, which knows the downgrade); if that fails too, restore the dump (the database
     as it was at that moment stays in `vaultx-<time>-na-<tag>.dump`). Then the
     previous code, packages, web interface and config, restart and the health check again.
- The state is in `/var/lib/vaultx-selfupdate/status.json` (*running*, *succeeded*, *rolled back*,
  *failed*). Vault-X reads the log from `update.log` in the same folder, which selfupdate.sh writes line
  by line: during the update the page shows it **live** (every 2 seconds, with *Follow the end*), also
  while Vault-X itself restarts. After that the log folds up, or stays open if the update was rolled
  back or failed.

By hand works too: `sudo /opt/vaultx/deploy/debian/selfupdate.sh v1.2.3`.

An update that is stopped halfway (a reboot, `systemctl stop`, or longer than 45 minutes) rolls back and
ends as *failed* or *rolled back*. If even that was not possible, Vault-X treats the update as failed after
an hour, and the button works again.

**Permission denied after a self-update to 0.9.7 or older.** Those versions wrote the new files readable for
root only, so the service did not start again. From 0.9.8 on this does not happen, and `vaultx.service`
repairs it before it starts (`deploy/debian/repair-permissions.sh`). If your installation is down because of it:

```bash
cd /opt/vaultx
sudo chmod -R go+rX backend frontend deploy docs extension obsidian-plugin venv CHANGELOG.md .git/HEAD .git/refs
sudo systemctl reset-failed vaultx
sudo systemctl restart vaultx
```

### Trusting the tag

The helper checks that the tag exists on the origin and is newer, but whoever can push a tag to the
origin repository can otherwise make every self-updating install run their code as root. Two
safeguards:

- **Signed tags (opt-in).** Set `VAULTX_UPDATE_ALLOWED_SIGNERS` (with `systemctl edit
  vaultx-selfupdate.service`) to a file in the `ssh allowed_signers` format, for example
  `release@example.org ssh-ed25519 AAAA...`. The helper then runs `git verify-tag` and refuses a tag
  without a valid signature from one of those keys. For GPG-signed tags set
  `VAULTX_UPDATE_GPG_VERIFY=1` and import the public key into root's keyring. Releases made in the
  GitHub web interface are not signed; sign the tag first (`git tag -s`) before you turn this on.
  `deploy/debian/update.sh` honours the same two variables: it follows a branch, so it runs
  `git verify-commit` on the new commit and puts the previous code back when the signature is
  missing or not allowed. Merge commits made on GitHub are signed with GitHub's GPG key; import it
  into root's keyring if you use `VAULTX_UPDATE_GPG_VERIFY=1` with them.
- **No install scripts.** The frontend is built with `npm ci --ignore-scripts`, so a compromised npm
  package cannot run code at install time. Python packages are only installed when
  `backend/requirements.txt` changes.

The build itself still runs as root. Building as an unprivileged user and installing signed,
prebuilt artefacts is the next step; ClusterForge installs are not affected (ClusterForge deploys).

Set it up: run `sudo /opt/vaultx/deploy/debian/update.sh` once. That installs the two units, sets
`StateDirectory=vaultx` in `vaultx.service` and writes `helper.json`.

## Audit

Every click on *Update now* is in the audit (`system.selfupdate`, with the tag), also a refused one
(e.g. under ClusterForge).
