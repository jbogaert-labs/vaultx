# Notifications via ntfy

Vault-X sends notifications to your phone via [ntfy](https://ntfy.sh): to the server you set up
(under ClusterForge it sets `NTFY_URL` to its central ntfy, e.g. `http://ntfy.lan`, on the phone
`https://ntfy.example.com`), topic `vaultx`. It is a plugin (`ntfy`, *Settings > Plugins*): off =
Vault-X sends nothing and the block disappears from *Integrations*.

## Setting up

Vault-X reads, the first one that is set wins:

| What | Integrations > Notifications (ntfy) | Environment (ClusterForge) | Empty |
|-----|-------------------------------|--------------------------|------|
| Server | *Server* | `NTFY_URL` or `VAULTX_NTFY_URL` | **notifications off** |
| Token | *Access token* (hidden) | `NTFY_TOKEN` or `VAULTX_NTFY_TOKEN` | **notifications off** |
| Topic | *Topic* | `NTFY_TOPIC` or `VAULTX_NTFY_TOPIC` | `vaultx` |
| Minimum priority | *Minimum priority* | `VAULTX_NTFY_MIN_PRIORITY` | 2 (info) |
| Notification on a full export | *Notification on a full export* | `VAULTX_NTFY_EXPORTS` | on |
| Also report infra | *Also report infra (without ClusterForge)* | `VAULTX_NTFY_INFRA` | off: ClusterForge reports infra |

- **Token**: the write token of the app account `app-vaultx` on the central ntfy. It may only write
  to `vaultx` and `vaultx-*` (the server already refuses the rest). The token reaches the
  environment through ClusterForge, never chat, git or a log. Without a token Vault-X sends nothing.
- **Old style**: a full topic URL such as `https://ntfy.sh/my-secret-topic` (without a topic next
  to it) still works, also without a token.
- **Precedence**: a value in *Integrations* wins over the environment. If an old value is still
  there (e.g. a former ntfy server), click *Clear*: `doctor` warns about it (*Integrations
  overrides NTFY_URL*).
- **Testing**: *Send test notification* on *Integrations* (with what is in the form, or otherwise
  the stored values), or on a node: `python -m app.cli ntfy-test`.

## The central notification system (agreements of 8/12)

All own applications report via the central ntfy on the mail relay cluster, one channel (topic) per
application; HomeCloud-X shows everything together, so you can see at a glance whether something is on
fire anywhere.

1. **Division of roles, no overlap.** ClusterForge reports **all infra** (service up/down, disk,
   backups, certificates, updates, database replicas) to the channel of the app concerned (Vault-X
   down therefore goes to `vaultx`, but comes from ClusterForge). An app reports **only its own
   functional matters**.
2. **Problems instead of a stream of messages.** Every notification has a fixed **problem ID**; a
   *Resolved* with the same ID closes it. Repeats are bundled.
3. **Fixed priority table**, the same for all apps:

   | Priority | Meaning | On the phone |
   |-----------:|-----------|-----------|
   | 5 | service down / data loss | sound even at night |
   | 4 | degraded / backup failed | high |
   | 3 | warning | default |
   | 2 | info | silent |
   | 1 | success / noise (e.g. "backup succeeded") | only in the list |

4. **Safety net**: if HomeCloud-X is down, ClusterForge also sends that by mail (relay); ClusterForge
   also monitors ntfy itself.

### How Vault-X does that

- **Problem ID** = the ntfy field `sequence_id`: `vaultx-<kind>-<hash>` (e.g.
  `vaultx-sso-plugin-3f9a0c1b2d4e`), letters, digits and `-`, at most 64 characters. The same matter
  always gives the same ID, on every node and after a restart; there is no name or e-mail address in
  it. It is also at the bottom of the text (*Problem ID: ...*). ntfy 2.16 or newer replaces the
  previous notification with the same ID on the phone; an older ntfy simply ignores the field.
- **Tags** for the central overview: `probleem` (opens or worsens a problem), `opgelost` (closes it,
  same ID) or `melding` (an event without an end, such as a sign-in from outside).
- **Resolved**: title *Resolved: <title of the problem>*, priority 2 (visible, without sound), same
  ID and Click link. Only comes if the problem itself was reported, also below the minimum priority.
- **Bundling**: Vault-X reports a problem once, again only if it gets worse (higher priority) or at
  a next step (expiry overview), and never more than once an hour. The same event at most once an
  hour; the next one says how often it happened in the meantime. Events of the same kind share one
  ID (e.g. `vaultx-login-ip-limiet`), so blocked attempts from different addresses replace each
  other instead of piling up.
- **Infra off**: what belongs to ClusterForge, Vault-X does not send (unless `VAULTX_NTFY_INFRA` is
  on, for a Vault-X without ClusterForge). If such a problem was still open from before, Vault-X
  closes it once with *Resolved* and "ClusterForge reports that", with the same ID.

## Rules

- **Standalone**: if ntfy is down or the token is missing, Vault-X simply keeps working. A
  notification waits at most 5 seconds and never makes a request or background job fail. What could
  not be sent goes into a queue and is retried (after 1, 2, 5, 15, 30 minutes and then every hour),
  for at most a day; such a notification gets *(Delayed: actually from ...)* added and keeps its
  problem ID.
- **Click**: every notification opens the right page in Vault-X (`VAULTX_PUBLIC_URL`).
- **No secrets or personal data**: notifications stay 72 hours in ntfy's cache and go through the
  phone. They say what happened, never who, from which IP address or with which browser; that is in
  the audit log behind the Click link. Vault-X strips e-mail addresses and tokens out once more to be
  safe.

## What Vault-X reports (channel `vaultx`)

Only its own functional matters:

| Notification | Priority | Kind | When | Click |
|---------|-----------:|-------|---------|-------|
| Sign-in without Authentik from outside | 3 | event | a successful sign-in with Vault-X password + second step from outside; per account and device once an hour | Audit log (`auth.login`) |
| Sign-in attempts from outside blocked | 3 | event | too many failed sign-ins from one outside address | Audit log (failed) |
| Sign-in attempts on the vault blocked | 3 | event | too many failed sign-ins of Bitwarden apps from one address | Audit log (failed) |
| Account locked / Vault locked | 3 | event | too many wrong passwords or codes in a row | Audit log (failed) |
| New device on a vault | 3 | event | an app, extension or CLI signs in for the first time (only the kind of device) | My vault > Apps, devices and security |
| Passkey to unlock a vault linked | 3 | event | plugin *Unlock the vault with a passkey*: someone links a passkey that opens a vault without master password (not who, not the passkey's name) | My vault > Apps, devices and security |
| Emergency access requested | 3 | event | someone requests emergency access; without a refusal they get access after the waiting time | Web vault |
| Emergency access opens / is open (+ Resolved) | 3, then 4 (5 on takeover) | problem | plugin *Expiry overview*: 1 day before the waiting time is over and when it is over; only for the vault of an instance admin | Web vault |
| Leaked password in your vault (+ Resolved) | 3 | problem | plugin *Password health*: the (daily) check in the web vault finds a newly leaked item; only counts, no names; only for the vault of an instance admin | Web vault |
| Sync with HomeCloud-X failed / warning (+ Resolved) | 4 | problem | a snapshot of vault and notes to HomeCloud-X failed, is behind, is too large or the check failed | Integrations |
| SSO plugin does not work (+ Resolved) | 4 | problem | the daily check of a rolled-out SSO plugin | SSO > SSO plugins |
| SSO plugin changed on the device (+ Resolved) | 3 | problem | files of an SSO plugin differ from the installed bundle (*Check on the device*, a rollout or the report of `deploy/sso-plugin-install.sh`); only paths | SSO > SSO plugins |
| Audit log: chain broken (+ Resolved) | 4 | problem | the daily check of the audit chain finds a row that was changed or deleted outside Vault-X; only the row number, no organization | Audit log |
| App no longer behind Authentik / reachable without Authentik (+ Resolved) | 4 | problem | Vault-X put Authentik in front of an app and that protection is gone | Catalog |
| Access request waiting (+ Resolved) | 3 | problem | someone requests access to an app | Dashboard |
| ... expires / ... expired (+ Resolved) | 2, 3, 4 | problem | plugin *Expiry overview*: 30, 7 and 1 day ahead and when it has expired (Vault-X's Authentik token, API keys, machine tokens of App secrets, vault items); see [verloopoverzicht.md](verloopoverzicht.md) | the page of what expires |
| App secrets read from a new IP address | 3 | event | plugin *App secrets*: a machine reads its secrets from an IP address it never used before (not its very first read: that is the machine you just set up, and it is in the audit log) | App secrets, that environment |
| Machine token used from an IP address that is not allowed | 4 | event | plugin *App secrets*: a read from outside the allowed networks of a machine, refused; the first one per address and day | App secrets, that environment |
| Machine token expired / Revoked machine token used | 3 / 2 | event | plugin *App secrets*: a machine asks for its secrets with an expired or a revoked token, refused; the first one per address and day | App secrets, that environment |
| New version of an SSO plugin | 2 | event | a newer version is ready to roll out | SSO > SSO plugins |
| Whole Configs vault exported / All notes exported / Emergency kit created / Vault exported | 3 | event | someone exports the whole Configs vault, all notes (unencrypted zip) or the vault (*Export…*, with *UNENCRYPTED* added when without password), or creates an emergency kit; only counts, per account and kind once an hour; can be turned off with *Notification on a full export* | Audit log (the export) |
| One-time link opened | 2 | event | a one-time Send was opened (the content is now wiped from the server); no name or content | Web vault |

The problems from the dashboard (apps behind Authentik, access requests, sync with HomeCloud-X) are
checked by one node every 5 minutes; warnings of a plugin that is off do not count.

## What ClusterForge reports (not Vault-X)

Vault-X does **not** send this (only with `VAULTX_NTFY_INFRA`, for a Vault-X without ClusterForge):

| Infra | Why ClusterForge | Visible in Vault-X |
|-------|---------------------|---------------------|
| Vault-X itself down / a node gone / database or replica | ClusterForge monitors the service and the nodes | `doctor`, `/api/v1/health` |
| Clock of a node drifts (time sync) | the clock comes from the host | Dashboard, *System status* (`doctor` check `klok`) |
| Backup (nightly `pg_dump`, `verify-backup`) | the backup job runs in ClusterForge | `python -m app.cli verify-backup` |
| Nightly config export failed | backup job | Dashboard, *Config exports* |
| Certificates of hosts (NPM) and of Authentik | certificates are infra | *Expiry overview* (with "ClusterForge reports") and Dashboard |
| App unreachable or returning errors | service up/down of that app, to that app's channel | Dashboard, Catalog |
| LDAP outpost does not answer | service up/down (Authentik) | Dashboard, SSO |
| Disk, updates | infra | - |

For other projects that adopt this: the same table, own channel, problem ID in `sequence_id` with
the name of the app in front, *Resolved* with the same ID, and the tags `probleem` / `opgelost` /
`melding`.

## Checking

- `python -m app.cli doctor` (and `GET /api/v1/health/details`) shows `ntfy`: where to (topic,
  server, with or without token), whether ntfy is reachable (`/v1/health`), whether *Integrations*
  overrides the environment and how many notifications are in the queue. Only *INFO*, *OK* or
  *ATTENTION*, never an error.
- `python -m app.cli ntfy-test`: a test notification from the node itself.
- In the database: `ntfy_states` (which notification when, which problems are open; no personal
  data, only kind plus id or hash) and `ntfy_outbox` (the queue).
