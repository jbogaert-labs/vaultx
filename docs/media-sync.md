# Sync with HomeCloud-X

Vault-X now and then puts an **encrypted, read-only snapshot** of all vaults and notes on
**HomeCloud-X** (a separate project that implements the receiving side). If Vault-X breaks,
HomeCloud-X keeps running: there you open the snapshot in the viewer (decrypted in your browser), and a
new Vault-X can restore it. The Bitwarden apps and extensions do not work with the snapshot; they do
not need to.

## Setting up

1. In HomeCloud-X: create a token for Vault-X.
2. Vault-X > *Integrations* > **Sync with HomeCloud-X**: URL of HomeCloud-X, token and a **passphrase** (at
   least 12 characters). Also keep the passphrase outside Vault-X (e.g. in your emergency kit or on
   paper): without the passphrase nobody can open the snapshot, not even you.
3. **Save** sends a first snapshot right away and shows the result below the form (succeeded, or
   failed with HomeCloud-X's error); the *Snapshots on HomeCloud-X* card below it follows without reloading.
   After that: *Send to HomeCloud-X now* (on that card) or wait: every
   `VAULTX_MEDIA_SYNC_INTERVAL_HOURS` (default 6) a new snapshot goes out, from one node at a time.
   `0` = only with the button. A failed attempt with the button also shows in the status (*Last
   error*).
4. The *Sync with HomeCloud-X* plugin (Settings > Plugins) turns everything off without deleting anything.

## What is in it, and what is not

- Users, organizations, teams, memberships, vault accounts (with the **encrypted** user key and KDF
  settings), folders, items with versions and attachments, shared vaults, notes with versions and
  attachments, the [Configs vault](configs-kluis.md) with versions, emergency access, security keys.
- Also: the recovery key of a vault, what each person archived in a shared vault, linked
  Authentik accounts, the Vault-X profile for browsers, and Links (collections and their members, tags,
  highlights and feeds).
- Not: Sends, published notes and shared link collections (make those links again), signed-in devices, unlocking
  with a device, sessions, API keys, archived copies of web pages (a pdf or image that you saved as a link
  does go along), NPM/Authentik configuration (that is what the config backup is for), statistics and
  reminders, audit, [App secrets](app-geheimen.md) (the database backup has them, and every node keeps its
  own encrypted copy).
- The vault content is already end-to-end encrypted; on top of that the whole snapshot goes through
  AES-256-GCM with a key from the passphrase (PBKDF2-SHA256, 600,000 iterations). HomeCloud-X only sees
  the header: time, instance, Vault-X version, schema and counts.

Format: `VXSNAP1\n<header as JSON>\n<AES-GCM(gzip(JSON))>`, with the header as additional data.

## Monitoring

- If a scheduled snapshot fails, Vault-X sends an ntfy notification (plugin *Notifications (ntfy)*,
  [ntfy.md](ntfy.md)) and the dashboard shows a warning until the next snapshot succeeds; then
  *Resolved* follows.
- The dashboard also shows a warning when no snapshot succeeded for longer than two intervals
  (+1 hour).
- `python -m app.cli doctor` (and `GET /api/v1/health/details`) then gives *ATTENTION* `media-sync`,
  never an error: the node keeps getting traffic.
- `/api/v1/metrics`: `vaultx_media_sync_ok` (1 succeeded, 0 failed, -1 no attempt yet) and
  `vaultx_media_sync_last_success_timestamp_seconds`.
- `GET /api/v1/media-sync/status?remote=false` gives the same state without contacting HomeCloud-X.
- Size: the Integrations card shows the size of the last snapshot, the metrics
  `vaultx_media_sync_last_size_bytes`. Above `VAULTX_MEDIA_SYNC_WARN_MB` (default 200, 0 = never)
  the dashboard and `doctor` give a warning: usually the attachments grow. A snapshot with 5000
  items takes a few seconds in the tests.

### Does the snapshot really work? `media-verify`

`python -m app.cli media-verify [--id <id>] [--json]` fetches the newest (or chosen) snapshot from
HomeCloud-X, opens it with this Vault-X's passphrase, checks that header and content match and compares
schema and counts (vaults, items, notes) with the live database. Nothing changes; the outcome goes
into the audit log (`media_sync.verify`) and from there into:

- `doctor`: *OK* "Snapshot verified … ago", *ATTENTION* when the check failed or found something
  (different schema, far fewer items than live, too old), *INFO* when it has never been checked;
- the dashboard (warning when the snapshot could not be opened);
- the metrics `vaultx_media_sync_verify_ok` (1/0/-1) and
  `vaultx_media_sync_last_verify_timestamp_seconds`;
- *Integrations* > *Sync with HomeCloud-X*: when the last check was and how it went (*snapshot works*,
  *with remarks*, *check failed* with the error, *check too old* after 2 days, *never checked*).
  The **Check now** button does the same as `media-verify` and shows every finding
  (`POST /api/v1/media-sync/verify`, admins only, same answer as `media-verify --json`).

Daily with the timer (one node is enough):

```
cp /opt/vaultx/deploy/debian/vaultx-media-verify.service /opt/vaultx/deploy/debian/vaultx-media-verify.timer /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now vaultx-media-verify.timer
systemctl start vaultx-media-verify.service && journalctl -u vaultx-media-verify -n 20
```

If the last successful check is older than 2 days, `doctor` says *warning* (the timer stopped or
runs on no node).

## Viewing when Vault-X is down

Open the viewer on HomeCloud-X (e.g. `https://media.example.com/vaultx/`), *Load latest snapshot from
HomeCloud-X* (or choose a snapshot file), passphrase, choose your account, master password. You see your
items (show/copy password, TOTP code), notes, configs (copy or download text) and attachments
(download). Everything happens in your browser; *Lock* wipes the keys.

The viewer is a single HTML file that Vault-X sends along with every push; you can also download it
under *Integrations* (*Download viewer*) and open it locally with a snapshot file. It shows notes
with the same formatting as *Notes* in Vault-X (callouts, tasks, footnotes, links between
notes, ```` ```tasks ```` and ```` ```dataview ````), read-only; *Source* shows the plain text. Images from
the attachments (`![[schema.png]]`) are shown in the note (decrypted in your browser), a link to
another attachment downloads it. Math and code colors stay source (KaTeX and highlight.js are too
large for every snapshot).

**Search** also looks in the content of notes and configs: under every hit is the first line where
the word occurs (*line 12: …*, with *(+2)* if it is on more lines), and the opened file shows every
hit highlighted, the first one in view. The renderer is in
`backend/app/static/vendor/vaultx-markdown.iife.js`, built with `npm run viewer-md` in `frontend/`;
CI checks that it matches the code.

## Restoring into a new Vault-X

The whole story (cluster again, admin, restore, signing apps in again) is in
[runbook-herstel-media.md](runbook-herstel-media.md).

Only into an **empty** vault (no vault accounts yet): Vault-X never overwrites anything. Users,
organizations and teams that already exist (same e-mail address or slug) are reused. The new Vault-X
must have the same database schema as the snapshot (it is in the header); so first deploy that
version with ClusterForge.

- Web interface (admin): *Integrations* > *Snapshots on HomeCloud-X* > *Restore into this Vault-X…*, choose
  a snapshot (Vault-X shows the unencrypted header: date, instance, Vault-X version, schema and
  counts; if the schema does not match, you cannot restore) and type `TERUGZETTEN`. That block only
  appears as long as there is not a single vault. The header alone:
  `GET /api/v1/media-sync/snapshots/<id>/header`. Or via the API: `POST /api/v1/media-sync/restore`
  with `{"snapshot": "<id>", "confirm": "TERUGZETTEN"}`.
- CLI on a node: `python -m app.cli media-restore` (newest on HomeCloud-X), `--id <id>`, or
  `--file snapshot.vxsnap` when HomeCloud-X is unreachable.

Then sign in with the same e-mail address and master password; the Bitwarden apps sync again.
Two-step verification of the vault only works if the new Vault-X has the same `VAULTX_SECRET_KEY`;
otherwise first `python -m app.cli reset-vault-2fa <e-mail>`.

The whole path (snapshot of Vault-X A, empty Vault-X B, restore in the web interface, vault open
again) runs in CI as `e2e/media_restore_e2e.py`, with a fake HomeCloud-X that follows the protocol below.

Keeping a snapshot as a file without HomeCloud-X: `python -m app.cli media-push --no-upload --out
/root/vaultx.vxsnap`.

## Protocol with HomeCloud-X

Everything under `<HomeCloud-X>/api/vaultx-sync/v1`, with `Authorization: Bearer <token>`:

| Method | Path | What |
|---------|-----|-----|
| `PUT` | `/snapshots/{id}` | Upload a snapshot (`application/octet-stream`); `id` = `YYYYMMDDTHHMMSSZ`; headers `X-VaultX-Sha256`, `X-VaultX-Created-At`, `X-VaultX-Instance`. Answer `201` |
| `GET` | `/snapshots` | `{"snapshots": [{"id", "size", "sha256", "created_at", "instance"}]}`, newest first |
| `GET` | `/snapshots/{id}` or `/snapshots/latest` | The blob |
| `PUT` | `/viewer` | The viewer (`text/html`); HomeCloud-X serves it to signed-in users |
| `DELETE` | `/snapshots/{id}` | Remove an old snapshot (Vault-X's retention policy, see below); `204`, `404` if it is already gone, `409` for the newest. If HomeCloud-X does not know this yet (`405`/`501`), Vault-X skips the cleanup |

## Retention on HomeCloud-X

After every successful push Vault-X cleans up on HomeCloud-X (backlog 95): it keeps the last
`VAULTX_MEDIA_SYNC_KEEP_LAST` (14) snapshots, plus the newest of every week for
`VAULTX_MEDIA_SYNC_KEEP_WEEKLY` (12) weeks and of every month for `VAULTX_MEDIA_SYNC_KEEP_MONTHLY`
(12) months, and deletes the rest with `DELETE /snapshots/{id}`. The newest always stays.
`KEEP_LAST=0` turns cleanup off. An error during cleanup still lets the push succeed; the audit log
(`media_sync.push`) says how many were removed (`pruned`, with the ids in `pruned_ids`) or that
HomeCloud-X does not know `DELETE` yet (`prune_unsupported`).

*Integrations* > *Snapshots on HomeCloud-X* shows what the last push cleaned up and, expanded, the newest
20 snapshots with their size and why each one stays: **last** (among the last `KEEP_LAST`),
**week** (the newest of its week) and/or **month** (the newest of its month). A snapshot without a
reason goes at the next push (e.g. after you shrank the policy). `GET /api/v1/media-sync/status`
gives the same information: `retention`, `snapshot_count` and per snapshot `kept`.
