# Obsidian with Vault-X (Vault-X Sync)

If you want to use **all Obsidian plugins** (Dataview, Tasks, Excalidraw, Kanban, Templater,
Calendar, …) on your Vault-X notes, use Obsidian itself as the editor and Vault-X as encrypted
storage. The Obsidian plugin **Vault-X Sync** (folder `obsidian-plugin/`) syncs an Obsidian vault
with the notes in Vault-X, on desktop and mobile.

- `.md` and `.canvas` become Vault-X notes (title = file name, folder = path, content = the whole
  text with frontmatter). You also see them in Vault-X > *Notes*, with links, backlinks, graph and
  history.
- All other files (images, PDFs, `.excalidraw`, …) become attachments with their path as name.
- Optionally also `.obsidian` (themes, community plugins and their settings), so a new device gets
  the same plugins. Never: the workspace (`workspace.json`) and Vault-X Sync itself. That way the web
  interface also gets the settings of *Daily notes* (`.obsidian/daily-notes.json`): **Today** in
  Vault-X then creates the same daily note as Obsidian, see [notes.md](notes.md#daily-note).
- Everything is end-to-end encrypted with your vault's user key, in the same format as the web
  interface. The server sees no titles, text or file names.

## Installing

1. Download the plugin from Vault-X itself: *Notes* > ⋯ > *Obsidian (Vault-X Sync)…* > `main.js` and
   `manifest.json`. The plugin is built along with the web interface (`frontend/vite.config.ts`) and
   is served at `/obsidian/vaultx-sync/`. Building it yourself also works:
   `cd obsidian-plugin && npm ci && npm run build`.
2. Put `main.js` and `manifest.json` in `<your vault>/.obsidian/plugins/vaultx-sync/`.
3. Obsidian > Settings > Community plugins > turn on *Vault-X Sync*.
4. Settings of Vault-X Sync: server (e.g. `https://vaultx.example.com`, or at home
   `https://192.168.1.160`) and your e-mail address.
5. Unlock with your master password (and the code of your authenticator app if your vault has
   two-step verification; the device is then remembered for 30 days).

Your vault must be activated (Vault-X > *My vault*). The device appears among your devices as
"Obsidian (<name of the vault>)" and you can sign it out there.

### Version per device

From Vault-X Sync 0.2.0 the plugin sends its version (header `X-VaultX-Sync-Version`). *Notes* > ⋯ >
*Obsidian (Vault-X Sync)…* > *Your devices* shows per device the version, when it last synced and
whether a newer version is ready (then: download and replace the two files again). Signed-out
devices are not listed. API: `GET /api/v1/me/notes/sync-devices` (only with the plugin *Obsidian
(Vault-X Sync)* on).

## Without a plugin: a plain folder (vaultx-notes)

If you do not want a plugin in Obsidian, or want your notes in another editor too, the command
**vaultx-notes** keeps a plain folder of Markdown files in sync with Vault-X. The real Obsidian app
opens that folder directly as a vault (*Open folder as vault*): `[[wikilinks]]`, tags, frontmatter,
`.canvas` and attachments are there as in Vault-X. Same engine, encryption and rules as the plugin;
it belongs to Vault-X's plugin *Obsidian (Vault-X Sync)*.

1. Download `vaultx-notes.mjs`: *Notes* > ⋯ > *Obsidian (Vault-X Sync)…* (served at
   `/obsidian/vaultx-sync/vaultx-notes.mjs`), or build it:
   `cd obsidian-plugin && npm ci && npm run build`. Needs Node.js 20 or newer.
2. `node vaultx-notes.mjs sync ~/Notes --server https://vaultx.example.com --email <you>`. The
   folder is created if it does not exist yet. It asks for your master password (and the code of
   your authenticator app; Vault-X then remembers the device for 30 days).
3. After that `node vaultx-notes.mjs sync ~/Notes` is enough: it remembers server, e-mail address
   and sync state per folder.

The command speaks English or Dutch, following `LC_ALL` or `LANG`.

**Verifying and updating.** For every download (`main.js`, `manifest.json`, `vaultx-notes.mjs`)
the dialog shows the **SHA-256**; compare with `sha256sum vaultx-notes.mjs` (macOS
`shasum -a 256`, Windows `Get-FileHash`). The build puts those values in
`/obsidian/vaultx-sync/versie.json`. If your Vault-X has a newer vaultx-notes, the command says so
after syncing (with `--watch` every day), with the download and the sha256.
`node vaultx-notes.mjs --version --server <url>` shows the version and whether that server has a
newer one; without an answer within 5 s everything simply continues.

| Option | What |
|-------|-----|
| `--watch` | keeps running: 10 seconds after a change and every `--interval` minutes (default 5); stop with Ctrl+C |
| `--config` / `--no-config` | also sync `.obsidian` (themes, plugins and their settings); off by default |
| `--passwordenv <name>`, `--passwordfile <path>` | master password from an environment variable or file, for a timer or cron (the second step must already be remembered then) |
| `--max-mb <n>` | largest attachment (default 25) |
| `--restore`, `--allow-deletions` | the answer when the sync stopped because [too much is gone](#when-a-lot-is-suddenly-gone); counts for one round |
| `logout <folder>` | forgets what this device knows about the folder; also sign the device out under *Your devices* |

- Without Obsidian, vaultx-notes recognizes a **rename** by the content: a note that disappeared
  while one with exactly the same content appeared is the same Vault-X note (the history stays).
  Renamed and changed between two syncs: then gone and new (the old one is in Vault-X's trash).
- **Deleting** from Vault-X goes to `.trash/` in the folder (as Obsidian does), never hard gone.
  Hidden folders (`.git`, `.trash`) and symbolic links are skipped; nothing ends up outside the
  folder.
- On disk, in `~/.config/vaultx-notes/` (Windows: `%APPDATA%\vaultx-notes`, or
  `VAULTX_NOTES_CONFIG`), readable only by you: server, e-mail address, device id, the "remember
  this device" token and the sync state (paths and hashes). Never the master password, the user key
  or an access or refresh token. One sync at a time per folder.
- In Vault-X the device appears as "vaultx-notes (<computer name>)" under *Your devices*, with
  version `<version>-cli`.
- A self-signed certificate (at home on the IP address): pass the CA with
  `NODE_EXTRA_CA_CERTS=/path/to/ca.pem`; vaultx-notes never turns the check off.

### Exporting as an Obsidian vault (zip)

*Notes* > ⋯ > *Export as Obsidian vault (zip)*: all notes as `.md`/`.canvas` in their folders, the
attachments and `.obsidian/app.json` with basic settings ([[wikilinks]], shortest path, update
links on rename, a single Enter is a new line as in Vault-X). Unpack and use *Open folder as vault*
in Obsidian. The zip is **not encrypted**.

## When a lot is suddenly gone

An empty folder, a network drive that is not mounted or another Vault-X account looks the same as "everything
was deleted". So before anything changes, the sync counts what is gone on either side. If that is more than
half (from 10 notes and files), or everything (from 3), it stops:

- Vault-X Sync shows *Sync paused* and asks: **Put them back**, **Delete them** or **Not now**. After *Not
  now* it stays paused; *Sync now* asks again.
- vaultx-notes stops with an error (exit code 1). Run it again with `--restore` to put them back, or with
  `--allow-deletions` to delete them on the other side too.

## How it syncs

- Every 5 minutes (configurable) and 10 seconds after a change; or with the command *Vault-X Sync:
  Sync now* / the icon in the sidebar.
- **Conflict** (the same note changed in two places): the version from Vault-X lands on the path,
  your local version becomes `<name> (conflict YYYY-MM-DD).md` and also goes to Vault-X. Nothing is
  ever lost silently.
- **Deleting** in Obsidian puts the note in Vault-X's trash (restorable). Deleting in Vault-X moves
  the file to Obsidian's trash. If it was changed on the other side in the meantime, it stays.
- **Turning off** *Also sync settings and plugins* (or `--no-config`) only stops syncing `.obsidian`: the
  files stay on this device, in Vault-X and on your other devices.
- **Renaming** in Obsidian renames the same Vault-X note (the history stays); renaming in Vault-X
  renames the file.
- **After a [key rotation](sleutelrotatie.md)** (0.2.3) Vault-X Sync is signed out: Obsidian
  reports "you are signed out (…). Unlock again"; unlocking signs in again with the new key. Every
  note then has a new revision, but the same content: Vault-X Sync rewrites no files for that and
  makes no conflict copy. What you changed in Obsidian in the meantime simply goes to Vault-X. The
  same applies if you only change *pinned* in Vault-X.
- **Only what changed** (0.2.4): the first sync after unlocking fetches all notes, after that Vault-X
  Sync only asks for what changed since the previous sync (and what is permanently gone), and it
  does not decrypt notes or file names it already knows. The attachment list only comes again if
  something changed (ETag). What Vault-X Sync remembers this way is in memory only: gone on lock or
  restart, never in `data.json`. With a Vault-X from before this version (without `/changes`) the
  plugin fetches everything every time, as before. The API is in [notes.md](notes.md#api).
- Files larger than 25 MB are skipped (notice).
- `.base` files (Obsidian Bases) go along as attachments. Vault-X shows them as a table where a note
  embeds them (`![[Books.base]]`), with the plugin *Obsidian Bases*: see
  [notes.md](notes.md#obsidian-bases).
- Boards of the Kanban plugin are plain notes. Vault-X shows them as a board and writes the same
  Markdown back, with the plugin *Obsidian Kanban*: see [notes.md](notes.md#obsidian-kanban).
- Excalidraw drawings (`.excalidraw.md`) are plain notes, the older `.excalidraw` and the exports
  (`.svg`, `.png`) attachments. Vault-X shows them as a drawing, read-only, with the plugin
  *Obsidian Excalidraw*: see [notes.md](notes.md#obsidian-excalidraw).

## Security

- The master password never leaves your device; only the derived hash goes to Vault-X, as with the
  Bitwarden apps. Signing in follows the same rules (second step, lockout after failed attempts,
  always a second step from outside).
- The user key is in memory only while Obsidian is open: after a restart you unlock again. On disk
  (the plugin's `data.json`) there are only a refresh token, the "remember this device" token and
  the sync state (paths and hashes, no content).
- The Obsidian vault itself is **unencrypted** on your device, as always with Obsidian. Use disk
  encryption on your laptop and phone.
- With *Sign out* in the plugin settings, or by signing the device out in Vault-X, access stops
  right away.
- **Limit per device**: at most 600 requests per minute per device
  (`VAULTX_NOTES_SYNC_RATE_PER_MINUTE`, 0 = no limit), so a misconfigured plugin does not flood the
  server. Above that Vault-X answers `429` with `Retry-After`; Vault-X Sync 0.2.1 (and `vaultx-notes`)
  then waits as long as asked, at most a minute at a time and five times per request, and continues
  (a large first sync then takes a bit longer). From 0.2.2 you see that it waits: in Obsidian one
  notice per sync ("too many requests from this device, Vault-X Sync waits 12 s") and *Vault-X:
  waiting 12 s (limit)* in the status bar; `vaultx-notes` writes a line per wait
  (`… waiting 12 s (attempt 1 of 5)…`). *Your devices* shows a "too many requests" notice if it
  happened in the last 24 hours; the web interface has no limit. The dialog names the limit;
  `doctor` reports (as info) how many devices hit it in the last 24 hours.

## For developers

- `src/engine.ts`: the sync without Obsidian (unit tests in `src/engine.test.ts`).
- `e2e/obsidian_sync_e2e.py` (repo root) runs `e2e/sync.ts` (two devices), `vaultx-notes` and
  `e2e/limiet.ts` against a real Vault-X. The latter starts a second Vault-X with a limit of 10 per
  minute: the device first uses it up, after which a full sync into an empty folder must still
  complete (429, wait for `Retry-After`, continue) and *Your devices* shows the notice. That step
  takes about a minute.
- `src/api.ts`: signing in (`/identity/connect/token`, client `desktop`) and the notes API
  `/api/v1/me/notes`, which accepts a Vault-X access token next to the web session.
- `src/cli.ts`, `src/nodefs.ts`, `src/vaultx-notes.ts`: the vaultx-notes command (a folder on disk
  as `LocalFs`, what it remembers per folder, the lock). Built by `esbuild.config.mjs` into
  `vaultx-notes.mjs` and by `frontend/vite.config.ts` into `/obsidian/vaultx-sync/vaultx-notes.mjs`.
- `e2e/obsidian_sync_e2e.py`: two devices against a real Vault-X, then two folders with vaultx-notes
  (rename, delete, conflict, `--watch`, what is on disk).
