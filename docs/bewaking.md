# Monitoring the apps behind NPM

Vault-X itself keeps an eye on whether your apps are reachable and whether the Authentik protection Vault-X
set is still there. What goes wrong is shown at the top of the **dashboard**, with a link to the app.

## Reachability per proxy host

Every 15 minutes (`VAULTX_APP_CHECK_INTERVAL_MINUTES`, 0 = off) Vault-X requests every active proxy
host with an app through NPM, like a visitor without a session (the same check as after
*Protect with Authentik*). The verdict:

| Verdict | When | On the dashboard |
|---|---|---|
| unreachable | timeout or connection refused | after 2 checks in a row |
| maintenance | 503 with Retry-After: a maintenance page (*Maintenance…* in Manage NPM, or from the app itself) | nothing |
| 5xx | another 5xx: nginx does not reach the app or the Authentik outpost | after 2 checks in a row |
| protection not working | Vault-X put Authentik in front of the host, but a visitor without a session is not sent to Authentik | at once |
| fine | everything else | nothing |

The last check is also shown per host on the app's page in the catalogue. Every change (from
fine to broken and back) goes into the audit log as `app.health`. With several nodes only one node
checks each host per round.

Vault-X requests NPM on the connection's address (or the *NPM check address* on the connection),
so the check says whether NPM reaches the app, not whether your internet connection works.

## Drift: protection removed outside Vault-X

If Vault-X put Authentik in front of a host (*Protect with Authentik*, or the SSO migration via
forward auth), and the NPM sync then no longer sees forward auth on that host, the
dashboard shows "Vault-X's Authentik protection is no longer in NPM". Someone then changed the host
in NPM itself, or restored an old config.

To fix it:

- if Authentik belongs in front: protect the host again (catalogue > the app > *Protect with Authentik*);
- if it is deliberately without Authentik: *SSO migration* > the app > *Roll back SSO…*. Vault-X then records
  that in the NPM journal (nothing changes in NPM) and the warning disappears.

## Certificates

On every NPM sync Vault-X also reads the certificate of every proxy host, with the
expiry date. It is shown in the catalogue with the host (red from 14 days before it
expires).

The dashboard warns for every certificate that **expires within 14 days or
has already expired** and is still on an active host, with the hosts and a
link to **Manage NPM → Certificates**. One warning per certificate, even
when a wildcard is on ten hosts. Unused certificates give no
warning.

NPM renews Let's Encrypt certificates itself, about 30 days before they expire.
So a Let's Encrypt certificate on the dashboard was not renewed: usually
port 80 does not reach NPM, or the DNS provider refuses (DNS challenge).
Renew it through **Manage NPM → Certificates → Renew** and read the
error message. You replace your own certificate with **New file**.

After renewing, the warning disappears at the next sync (or at once with
**Read again now** on the connection).

## Authentik: failed logins and denied access

Administrators see the card **Authentik: failed logins and
denied access** on the dashboard, for the last 24 hours or 7 days. Vault-X reads
Authentik's events API (`/api/v3/events/events/`) live for this and stores nothing:

- **Failed logins per user** (`login_failed`), with the IP addresses. For an
  unknown user the typed name is shown.
- **Denied access per app** (`policy_execution` with `passing: false`), with the
  users. Authentik only writes that for a policy with **Execution
  logging** on (Customization → Policies → edit). A binding on a group
  or user without a policy is not logged by Authentik: whoever is denied by it
  does not show up here.
- **Opened per app** (`authorize_application`), for comparison.
- The last 30 failed logins, denials and suspicious requests
  (`suspicious_request`).

Per kind Vault-X counts the last 200 events; if there are more in the
chosen period, the card says so. The Authentik token needs
`view_event` for this. If Authentik is down, the card says so and the rest
of the dashboard keeps working.

API: `GET /api/v1/authentik-events?hours=24` (1 to 168, administrators only).

## After an update: `doctor`

One command on a node (with ClusterForge on every node, as root) says whether Vault-X runs healthily.
It changes nothing:

```bash
set -a; . /etc/vaultx/vaultx.env; set +a; cd /opt/vaultx/backend && \
  /opt/vaultx/venv/bin/python -m app.cli doctor
```

```text
OK      database      Reachable
OK      migraties     Schema at the newest migration (0025)
OK      instellingen  No test settings active
OK      authentik     API reachable, token valid, 2 outpost(s)
OK      npm NPM       http://192.168.1.x:81 signed in (NPM 2.16.0)
```

The levels are `OK`, `ATTENTION`, `ERROR` and `INFO`; the check names (second column) are fixed ids.

- **migraties ATTENTION**: the database is already newer than this node's code. Normal during a
  rolling update (another node has already been updated); update this node too.
- **migraties ERROR**: the code is newer than the schema. ClusterForge runs the migrations on an
  update; if it shows anyway, that step did not run (see the ClusterForge log).
- **npm ... password cannot be decrypted**: this node has a different `VAULTX_SECRET_KEY` than
  the node on which the connection was created. Set the same key on every node.
- **databasegrootte** (INFO): how big the database is and the five largest tables, with their indexes,
  e.g. `1.8 GB in total. Largest tables: link_archives (copies and archives of Links) 1.5 GB of which
  pdf 900.0 MB, full page 450.0 MB, ...`. That way you see where the space and the nightly dump
  go (a Linkwarden import with `--files` brings all archives along). It also shows the size of the audit log
  and how long it is kept ([audit.md](audit.md#retention)). Never a warning or error.
- **pakketten**: do the Python packages in this node's venv match `backend/requirements.txt`?
  After an update with new versions (preflight: `pip_install: true`) every node must
  run `pip install -r backend/requirements.txt`. **OK**: how many packages match. **ATTENTION**: which
  packages are missing or have another version (e.g. `fastapi 0.149.0 (needed >=0.166.0,<0.167)`), with
  the `pip` command for that venv and `systemctl restart cf-vaultx`. **INFO**: no `requirements.txt`
  next to the code. Never an error: a node with older versions usually just runs (and if a
  package is missing, Vault-X does not start and `doctor` does not run either: see
  [clusterforge.md](clusterforge.md#when-to-do-what)).
- **geheime-sleutel**: does everything Vault-X itself encrypted with `VAULTX_SECRET_KEY` open? Those are
  the values in *Integrations*, the passwords of NPM connections, the client secrets of automatic
  login, the bind password of the LDAP outpost, the authenticator apps of vaults and of Vault-X logins
  and the API keys of vaults. **OK**: how many open. **ATTENTION**: per kind how many do not
  open and what you do then; the key changed (a restore with another env file, a
  new key) or differs between the nodes. First put the same, old key back everywhere if you
  still have it; otherwise fill in again what the message names
  ([backup.md](backup.md#a-different-vaultx_secret_key)). **INFO**: nothing to check yet. Never
  an error: the vaults, sessions and signing in with e-mail and master password just work.
- **authentik ERROR**: token expired or revoked, or Authentik unreachable
  (see [runbook-authentik-plat.md](runbook-authentik-plat.md)). The token may be in the environment or in
  *Integrations > Authentik API*; `doctor` on the command line also reads Integrations.
- **authentik-provider ATTENTION**: Vault-X's OAuth2 provider in Authentik (found by
  `VAULTX_OIDC_CLIENT_ID`) lacks something that makes signing in through Authentik fail: the redirect URI
  `<address>/auth/callback` of `VAULTX_PUBLIC_URL` or of an address in `VAULTX_EXTRA_ORIGINS`
  (Authorization, matched as Authentik does: strict literally, regex as a full match), a
  scope from `VAULTX_OIDC_SCOPES` (without `email` no vault, without `profile` no groups), the
  signing key (Vault-X refuses HS256), *Include claims in id_token* or grant type
  `authorization_code`. Local login keeps working in the meantime. **authentik-provider INFO**: the
  e-mail mapping gives `email_verified: false` (Authentik's default; see
  [authentik.md](authentik.md#provider-applications--providers--oauth2openid-provider)), there is no
  Logout redirect URI `<address>/login?logged_out=1` or no back-channel logout, or the API token may not read
  the provider or the scope mappings. Never an error.
- **ldap** (only with the *LDAP outpost* plugin on): can Vault-X sign in through Authentik's LDAP outpost
  (tab **Authentik (LDAP)** at sign-in)? **OK**: the outpost's bind account on the
  SSO migration page binds and sees users (with `VAULTX_LDAP_URL` and without a bind account: the
  outpost answers), and Authentik sees a running instance of the outpost, with host name and
  version. **ATTENTION**: the outpost does not answer, the bind is refused, the bind account sees
  nobody (then signing in with an e-mail address fails, with the username it works), the
  bind password cannot be decrypted (`VAULTX_SECRET_KEY` changed?), `VAULTX_LDAP_URL` is
  invalid, or Authentik sees no running instance, has heard nothing for more than 10 minutes or no longer
  knows the outpost. What to do then: [runbook-ldap-login.md](runbook-ldap-login.md). **INFO**:
  LDAP login is off or not used (no tested outpost yet), no bind account (only
  signing in with the username), `ldap://` without TLS, a certificate that is not
  verified, an outpost older than Authentik (set the image to Authentik's version), or no
  API token. Never an error: signing in through Authentik and with e-mail and master password also works when
  the outpost is down. The check takes at most 15 seconds.
- **outposts** (with an Authentik API token): every Authentik outpost (proxy, LDAP, RADIUS, RAC, also
  the embedded one), one line per outpost. **OK**: the number of instances that reported in the last 10
  minutes, with host name and version. **ATTENTION**: Authentik sees no running instance while
  providers are attached to the outpost (the container is not running, or does not reach Authentik: `AUTHENTIK_HOST`,
  token), one or all instances did not report for more than 10 minutes, or an instance runs a
  different version than Authentik expects (set the outpost's image to that version, e.g. `docker compose
  pull` and `up -d`). **INFO**: an outpost without providers and without an instance (not in use), no
  API token, or the token may not read the outposts (`authentik_outposts.view_outpost`). Never an
  error: signing in with e-mail and master password also works when an outpost is down. At most 15
  seconds. ntfy notifications about outposts come from ClusterForge, not from Vault-X.
- **bitwarden INFO**: Bitwarden apps that synced in the last 30 days with an older version
  than CI tests (`BITWARDEN_TESTED`), with name, type, version and owner, e.g. `chrome (Chrome extension
  2026.5.0, of alex@…)`. They usually still work; update them. Signed-out devices and Vault-X's own
  clients (Vault-X Sync, Invuller) do not count.
- **bitwarden-sso** (only with the *Bitwarden apps through Authentik* plugin on): **OK** says how many
  active accounts with a vault are linked to an Authentik account and can therefore sign in through Authentik
  in the Bitwarden apps, how many apps already did, and which server URL and SSO identifier to use in the
  apps. **INFO**: no account is linked yet (user menu > *Authentik accounts*).
  **ATTENTION**: `VAULTX_PUBLIC_URL` is not https; the apps want https. Never an error: signing in with
  e-mail and master password always works (see [bitwarden.md](bitwarden.md#signing-in-via-authentik-plugin-bitwarden-sso)).
- **nodes ATTENTION**: not every node runs the same commit, e.g. `vaultx-1 and vaultx-2: 4f2c9e1;
  vaultx-3: 8da8021`. Every service reports in the database at start-up and then every 5 minutes
  (host name, commit, version); a node counts if it reported in the last 15 minutes.
  During a rolling update this is briefly normal; if it stays, apply the update to that
  node or restart `cf-vaultx.service` there. A second **ATTENTION** says the service on *this*
  node still runs an older commit than the code on disk: the service did not restart after the update.
  **nodes INFO**: a node that has not reported for more than 15 minutes (stopped or removed); after
  7 days it disappears from the list. The dashboard shows the same warning to administrators.
- **klok**: does every node's clock match the database's? Every node measures it when it
  reports every 5 minutes (and the node running `doctor` measures again); the *Clock* column in the
  *Nodes* table on *System status* shows the difference per node (`+0.2 s` = ahead). **OK**: the largest
  difference. **ATTENTION** from 5 seconds, with the difference per node: two-step verification codes
  are valid for 30 seconds, so from 30 s they fail (as do Bitwarden app sign-ins) on that
  node only, which through the VIP feels like "sometimes it does not work". Turn on time synchronisation: in an
  LXC container the clock comes from the Proxmox host (`chronyc tracking` on that host); on a VM or server
  `timedatectl status` must show *System clock synchronized: yes* (otherwise `timedatectl set-ntp true`
  or chrony). If all nodes are off by the same amount, the database server's own clock is wrong. The
  dashboard shows the same warning to administrators; through ntfy ClusterForge reports it (infra), not
  Vault-X. **INFO**: no measurement yet. Never an error.
- **passkeys** (backlog 271): do security keys and passkeys (WebAuthn) work on the Vault-X address?
  They are tied to a domain name, the *rp-id*: `VAULTX_WEBAUTHN_RP_ID` or otherwise the host of
  `VAULTX_PUBLIC_URL`. **OK**: which name they are tied to, on which addresses they work and how many there are
  (for the Vault-X login, for the vault, to unlock the vault). If you change that name,
  everyone must register them again. **ATTENTION** with what to do: `VAULTX_PUBLIC_URL` is not https
  (browsers only hand out keys over https or on localhost), the rp-id does not fit the address (leave
  `VAULTX_WEBAUTHN_RP_ID` empty, or put the host or a parent domain in it), the rp-id has no dot
  (browsers refuse such a name), or there are keys while Vault-X only has an IP address.
  **INFO**: Vault-X only has an IP address (then the second step goes through the authenticator app or the
  recovery code), and per extra address from `VAULTX_EXTRA_ORIGINS` where they do not work: an IP address such as
  the VIP's LAN address, another domain or no https. Never an error. Which kinds there are:
  [passkeys.md](passkeys.md).
- **achtergrondtaken** (backlog 279): are the background jobs running? Every node runs them itself (NPM sync,
  monitoring of the apps and the LDAP outpost, temporary access, SSO plugins, ntfy, expiry, config export,
  HomeCloud-X sync, RSS feeds, readable copies, link check, audit log clean-up, audit chain check,
  trash, key rotations) and reports after every round when it ran, how long and whether it succeeded. **OK**: how many
  jobs ran on time, are not due yet after starting or are off (plugin or setting, e.g.
  `VAULTX_NPM_SYNC_INTERVAL_MINUTES=0` or ntfy not set up). **ATTENTION** per job that has not run for 3 rounds plus 15
  minutes (or never, while a node has been running that long), that is stuck on an active node
  while another node does run it (then restart `cf-vaultx.service` on that node), or that failed 3 times
  in a row. Of an error Vault-X only keeps the kind (e.g. `TimeoutError`); the explanation is in the node's
  log (`journalctl -u cf-vaultx.service`). **INFO** as long as migration 0081 has not run. Never an
  error.
- **back-up**: when the last nightly backup succeeded and when it was last checked. `backup.sh` and
  `verify-backup` report that themselves. **ATTENTION**: the last one failed, there was none in two days, or
  the check could not restore it. **INFO**: nothing ever reported (another tool makes the backup, e.g. the
  Vault-X template of ClusterForge), or the check was skipped because the backup is encrypted. Never an error.
- **live-sync ATTENTION**: a WebSocket handshake through `VAULTX_PUBLIC_URL` to `/notifications/hub`
  does not reach Vault-X, e.g. `a 404 instead of the hub`. Then the Bitwarden apps get no
  live sync and Vault-X's log shows `GET /notifications/hub 404`: a proxy on the way dropped the
  upgrade. The message says where: in NPM (see the message **npm … websockets**) or, if NPM
  is right, in the nginx on the nodes (`location /notifications/` with `Upgrade` and `Connection`,
  as in `deploy/debian/nginx-vaultx.conf`). A redirect (forward auth) or a refusal
  in front of Vault-X (access list) also gives ATTENTION. The probe sends no token; Vault-X refuses it with
  401 and the header `X-VaultX-Hub`, and from that the probe sees it reached the hub.
  **live-sync INFO**: this node does not reach the public URL itself (DNS, firewall); nothing
  wrong for the apps, just no probe.
- **npm … websockets ATTENTION**: Vault-X's proxy host in NPM does not pass the WebSocket upgrade
  to `/notifications/hub`: *Websockets Support* is off, or an own `location /` in *Advanced*
  sets `proxy_set_header` itself (e.g. for a CSS theme with `sub_filter`) and therefore does not inherit NPM's
  websocket rules. The message gives a `location /notifications/hub` to paste into Advanced.
  On *System status* that message has **Fix…** (plugins System status and NPM,
  instance administrators only, the connection must have *Vault-X may change*): Vault-X first shows what
  it changes in NPM and then runs it through Manage NPM, with check, journal and rollback.
  If the switch is enough, it turns on *Websockets Support*; otherwise it puts the block
  `vaultx:websockets` in Advanced (`location ^~ /notifications/hub` with `Upgrade` and `Connection`). The rest of
  Advanced, such as the theme and the headers, stays.
- **proxy ATTENTION**: what is in front of Vault-X (NPM, the nginx on the nodes), seen through
  `VAULTX_PUBLIC_URL` like a browser. *Vault-X sees requests as http, not https*: the nginx on the
  nodes does not trust `X-Forwarded-Proto` from NPM. Put NPM's IP in
  `/etc/vaultx/nginx-realip.conf` (`set_real_ip_from`) or, with the ClusterForge nginx template, the
  map `$vaultx_proto` and `proxy_set_header X-Forwarded-Proto $vaultx_proto` as in
  `deploy/debian/nginx-vaultx.conf` (#84). *No Content-Security-Policy*: the browser does not protect the
  web vault against injected scripts. *A CSP does not allow WebAssembly*: an account with
  Argon2id does not unlock the web vault (often a second CSP from Advanced in NPM).
  **proxy INFO**: more than one CSP (the browser applies them all; keep them only on the nodes), the
  CSP does not report blocked content to Vault-X (`report-uri`/`report-to` or the
  `Reporting-Endpoints` header is missing, #119), no HSTS over https (NPM, SSL tab, *HSTS Enabled*), or
  this node does not reach the public URL. `proto` in `/health` says which scheme Vault-X sees.

Every `ERROR` gives exit code 1, so a script can stop on it. Secrets (passwords, tokens)
never appear in the output.

**Running one check** (for a timer, a monitor or ClusterForge): `doctor --only media-sync`,
or several with commas or a repeated `--only` (`--only npm,authentik`). Names: `database`,
`migraties`, `databasegrootte`, `instellingen`, `pakketten`, `geheime-sleutel`, `authentik`, `authentik-provider`, `ldap`, `outposts`, `npm` (all connections), `live-sync`, `proxy`, `api-sleutels`,
`audit`, `plugins`, `media-sync`, `ntfy`, `push`, `bitwarden`, `bitwarden-sso`, `nodes`, `klok`, `passkeys`, `achtergrondtaken`, `back-up`; the same as `x-vaultx-checks` in the contract. The exit code then only counts those
checks, except an unreachable database (which is always included). An unknown name gives
exit code 2. Through the API: `GET /api/v1/health/details?only=media-sync` (unknown: 422).

### In the web interface: *System status*

Menu **System status** (plugin `systeemstatus`, instance administrators only, backlog 150) shows
the same checks as `doctor`, with what needs attention at the top, and **Check again**. Below that
the **nodes**: per node the commit, the version, when the service started and when it last
reported. A node with a different commit than the rest gets *different commit*; a node that has not reported for a
quarter of an hour *no longer reports*. No SSH needed.

The checks are run by the node that gets the request (behind the VIP the active one); checks of the code
on disk, such as `migraties`, therefore apply to that node. The nodes table comes from the database and shows
all nodes. The page uses `GET /api/v1/system/checks` (like `/api/v1/health/details`, but
always `200`, even with an error, and independent of the Dashboard API plugin) and `GET /api/v1/system/nodes`.

**Background jobs** (backlog 279). Below the nodes, per background job (NPM sync, RSS feeds,
link check, ntfy, ...) and per node: when the last round ran, how long it took and whether it succeeded, with
the job's state: *on time*, *not due yet* (just started), *late* (3 rounds plus 15 minutes
nothing), *failed* (3 times in a row) or *off* (plugin or setting). A node where a job is stuck
while another node does run it gets *no longer runs here*. Every node runs all jobs itself;
what may only happen once (fetching a feed, syncing a connection) the job claims in the
database, so *on time* on every node is normal. Of an error Vault-X only shows the kind (e.g.
`TimeoutError`); the explanation is in that node's log. API: `GET /api/v1/system/jobs`. `doctor` says
the same in the `achtergrondtaken` check.

**New in this version** (backlog 183). After an update through ClusterForge, the top of *System status* shows
which PRs were added since the previous version this Vault-X ran: per PR the number (link to
GitHub), what it is, the migration and the *On update* column from `CHANGELOG.md`, with *To do* or
*Good to know* like the preflight. The dashboard shows a notice to administrators (*Vault-X has been
updated: …*) until you choose **Seen**; that applies per administrator. After that the last update stays viewable at the bottom of
*System status*. How it works: every node checks at start-up (and at every node report,
every 5 minutes) whether the `CHANGELOG.md` next to its code contains PRs Vault-X did not know yet. A
node that still runs the old code during a rollout adds nothing; nodes that start at the same time make
one update together. The first start with this feature is the starting point: only the update after that shows something.
Never through ntfy (an update is not a problem, and ClusterForge reports itself what it rolls out). API:
`GET /api/v1/system/releases` and `POST /api/v1/system/releases/seen`.

**Newer version** (plugin `updates`, backlog 184, **off by default**). When on, Vault-X asks GitHub
which commit is on `main` as soon as an administrator opens *System status*, and reads that commit's `CHANGELOG.md`:
which PRs are added compared with the code running here, with their migration and *On update*,
and the full commit to set in ClusterForge (*cluster > Change > Vault-X version*, with
**Copy**). The answer is remembered for an hour per node; **Check again** asks again
right away (at most once a minute). GitHub down, slow (5 s) or the limit of 60 requests per hour reached:
*not checked*, never an error. Vault-X sends nothing along: two GETs without a token, version or users.
Your own fork: `VAULTX_UPDATES_REPO` (e.g. `you/vaultx`) and `VAULTX_UPDATES_BRANCH`. API:
`GET /api/v1/system/updates` (`?vernieuwen=true` to bypass the cache).

Below that (backlog 270) **Authentik and Nginx Proxy Manager**: per component the version running, the
newest and whether you are behind (*newer*, *current*, *unknown*), with a link to the release notes.

- **Authentik** says it itself: Vault-X requests `GET /api/v3/admin/version/` with its token. If Authentik
  itself does not check for updates (`AUTHENTIK_DISABLE_UPDATE_CHECK`), Vault-X takes the latest release of
  `goauthentik/authentik` on GitHub. The link goes to the release notes of that year.month, with what you
  must do on the update.
- **NPM**: per NPM connection `GET /api/` (without signing in) for the version running; the newest is the
  latest release of `NginxProxyManager/nginx-proxy-manager` on GitHub, one request for all connections.
- Pre-releases do not count (GitHub only returns regular releases for *latest*). If something
  newer than the latest release already runs, it says *current*.
- Vault-X does **not** update Authentik and NPM: you do that where they run (e.g. their container or
  ClusterForge), after reading the release notes. Authentik, NPM or GitHub down: *unknown*, with the reason, never an
  error. The same hour in the cache and the same *Check again* button. API:
  `GET /api/v1/system/updates/components`.

### For ClusterForge: `--json` and `/api/v1/health/details`

`doctor --json` and `GET /api/v1/health/details` return the same object:

```json
{
  "status": "warn",
  "ready": true,
  "version": "0.7.0",
  "node": "vaultx2",
  "migrations": {"expected": ["0027"]},
  "counts": {"ok": 4, "warn": 1, "fail": 0, "info": 0},
  "findings": [
    {"check": "database", "level": "ok", "message": "Reachable"},
    {"check": "instellingen", "level": "warn", "message": "..."}
  ]
}
```

- `status`: `ok`, `warn` or `fail` (the worst level). `ready`: not a single `fail`; only decide
  on that; warnings (e.g. an unused API key) do not stop an update.
- The endpoint needs an API key of an **instance administrator** (`Authorization: Bearer
  vxk_...`, created on your user page) or the regular login, and answers `200` if `ready`
  is true, otherwise `503`. Request it per node on its own IP, not through the VIP:

```bash
curl -fsS -H "Authorization: Bearer $VAULTX_DOCTOR_KEY" http://192.168.1.157/api/v1/health/details
```

`curl -f` then stops with an error as soon as a node is not fine. Every call talks to Authentik and
every NPM connection; so request it after an update, not every few seconds (that is what
`/health/ready` is for).

#### Contract (JSON schemas)

The shape of this output is fixed in the repository, so a ClusterForge job does not silently break:

- [contract/doctor-report.schema.json](contract/doctor-report.schema.json): `doctor --json`,
  `verify-backup --json` and `GET /api/v1/health/details`;
- [contract/health-ready.schema.json](contract/health-ready.schema.json): `GET /health/ready`.

`backend/tests/test_contract.py` checks in CI that the real output (also with errors, 503 and
missing settings) matches those schemas. Fields can be added; existing fields
do not change without the schema changing too. In a job, decide on `ready`, `status`,
`counts` and `findings[].check`/`level`, never on the text of `message`.

### Metrics for Prometheus: `/api/v1/metrics`

For a graph or an alert over time. Only counts and states, never content or
e-mail addresses; does not talk to Authentik or NPM, so requesting every 30 to 60 seconds is fine.
The same key as above (instance administrator).

| Metric | Meaning |
| --- | --- |
| `vaultx_info{version,node}` | Version and node |
| `vaultx_migrations_ok` | 1 if the schema is at this code's migration |
| `vaultx_users{state="total|active|locked"}` | Users |
| `vaultx_sessions_active` | Active web sessions |
| `vaultx_vault_accounts`, `vaultx_vault_items{owner="personal|shared"}` | Vaults and items |
| `vaultx_vault_attachment_bytes`, `vaultx_shared_vaults` | Attachment storage, shared vaults |
| `vaultx_npm_sync_ok{connection}`, `vaultx_npm_sync_last_timestamp_seconds{connection}` | NPM sync |
| `vaultx_ldap_outpost_ok{organization}` | 1 ok, 0 error, -1 not checked yet |
| `vaultx_http_requests_total{status="2xx|3xx|4xx|5xx"}` | Requests on **this node** since start |
| `vaultx_request_duration_seconds_sum/count{endpoint="sync|login"}` | Duration of sync and login |

Requests are counted per node; so request every node separately, on its own IP:

```yaml
# prometheus.yml
scrape_configs:
  - job_name: vaultx
    metrics_path: /api/v1/metrics
    authorization:
      credentials: vxk_...   # API key of an instance administrator
    static_configs:
      - targets: ["192.168.1.157", "192.168.1.158", "192.168.1.159"]
```

Example alerts: `vaultx_migrations_ok == 0` (a node still runs old code),
`vaultx_ldap_outpost_ok == 0`, `time() - vaultx_npm_sync_last_timestamp_seconds > 3600`,
`rate(vaultx_http_requests_total{status="5xx"}[5m]) > 0`.

## See also

- LDAP outpost: [ldap-outpost.md](ldap-outpost.md#monitoring)
- Nightly config export: [config-export.md](config-export.md)
- When Authentik is down: [runbook-authentik-plat.md](runbook-authentik-plat.md)

## `/health/ready` for ClusterForge and load balancers

`GET /health/ready` (without login) answers:

| Answer | Meaning |
|---|---|
| `200`, `"migrations": "ok"` | database reachable and at this code's migration |
| `200`, `"migrations": "ahead"` | the database is already newer (another node has been updated); this node still runs the old code, normal during a rolling update |
| `503`, `"migrations": "behind"` | the code expects a newer migration; `expected` and `schema` show which |
| `503`, `"writable": false` | the database answers but only allows reading: a replica, or a server that is no longer the primary |
| `503`, `"database": "down"` | database unreachable, or no answer within 3 seconds |

When the database server disappears without an answer (power, network), Vault-X gives up on a new connection
after 5 seconds and on an existing one after 8. Other values can be set in the address, for example
`VAULTX_DATABASE_URL=...?connect_timeout=10&tcp_user_timeout=20000`. With several addresses in the URL, add
`target_session_attrs=read-write` so Vault-X only connects to the primary.

After an update in ClusterForge a node may only rejoin the VIP once it returns `200`. `update.sh`
already waits for this.

### Writing during a rolling update

If the database is already at a newer migration than a node's code (`"ahead"`), that
node refuses changes (`POST`, `PUT`, `PATCH`, `DELETE`) with `503`, `Retry-After: 30` and the message
"Vault-X is being updated". Reading keeps working, as do signing in and refreshing tokens (`/identity`,
`/auth`), so the Bitwarden apps are not signed out. As soon as the node itself has been updated,
the refusal disappears by itself (the node checks again every 15 seconds).
