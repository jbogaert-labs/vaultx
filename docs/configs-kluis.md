# Configs vault (plugin `configs-kluis`)

A separate, end-to-end encrypted vault for **whole files**: nginx configs, `docker-compose.yml`,
`.env` files, systemd units, scripts, txt files and templates. Not notes (that is
[Notes](notes.md)) and not passwords (those are vault items), but files in folders and subfolders,
exactly as they are on a server, with versions, search and syntax colors.

Like the vault and the notes, everything is encrypted in your browser with your vault key. The
server only stores encrypted text: no content, no file names and no folder names.

## Opening

Menu **Configs vault**. The first time you unlock with your master password, as with Notes (the
same key: whoever already has Notes open sees the configs right away). After 15 minutes without
activity the vault locks by itself (choose per browser on *My vault* > *Apps, devices and security*
> *Lock after inactivity*); **Lock** at the bottom left does it right away.

## Folders and files

- **+ File** creates a file in the folder that is open. You type the path with `/` for folders,
  e.g. `nginx/sites/vaultx.conf`; a folder that does not exist yet is created by itself.
- **+ Folder** creates an (empty) folder. Folders without files stay until you throw them away.
- Click a folder for its content (name, language, size, last changed). Clicking again collapses or
  expands it. On a folder: **Rename or move…** (everything in it moves along), **Export folder
  (zip)** and **Move folder to trash**.
- On a file, menu **⋯**: **Rename or move…** (a new path, so also to another folder), **Make a
  copy…** and **Move to trash**. Dragging a file to a folder in the tree also moves it.

### Templates

Files in a folder `templates` (or `template`), and files with `template`, `.tpl`, `.tmpl`, `.j2`
or `.jinja` in the name, are templates: with **+ File** you choose a template under **Start with**
instead of an empty file. It also works from an open template: **⋯ > New file from this
template…** opens the same dialog with that template already chosen and the fields in view right
away. The suggested path drops the `templates` folder and `.tpl`/`.tmpl` or the word `template` from
the name (`templates/nginx/site.conf.tpl` becomes `nginx/site.conf`). For any other file **Make a
copy…** does the same.

**Fields.** Put `{{name}}` or `{{name|default}}` in a template (spaces are allowed:
`{{ domain }}`, `{{ port | 443 }}`). If you choose that template with **+ File**, the dialog asks a
value per field (the default is already filled in) and the browser fills them in, everywhere the
field occurs. An empty field leaves `{{name}}` as it is. A name consists of letters, digits, `_` and
`-`; `{{ item.name }}`, `{{ .Values.x }}`, `${{ github.token }}` and `{{#each}}` (Jinja, Helm,
GitHub Actions, Handlebars) are therefore not fields. In a Jinja file (`.j2`, `.jinja`) *fill in*
is off by default, because there `{{ x | lower }}` is a filter; in another file with such a filter
you untick it yourself.

## Editing

**Edit** opens the editor: a plain text area with the colors underneath, so selecting, undo
(Ctrl+Z), pasting and find in page (Ctrl+F) work as always.

- **Save** or **Ctrl+S** saves. There is deliberately no auto-save: you save a config when it is
  done, and every save becomes a version.
- **Tab** indents as the file already does (tabs, or as many spaces as the smallest indentation),
  **Shift+Tab** outdents, also for several selected lines. **Enter** takes over the indentation of
  the line above.
- **Esc then Tab** leaves the text area (keyboard: no trap).
- **Language** chooses the colors. *Automatic* looks at the name (`.conf` in an nginx folder or
  with `server {` blocks is nginx, otherwise INI), at known names (`Dockerfile`, `.env`) and at the
  first line (`#!/bin/bash`, `#!/usr/bin/env python3`). Languages: shell, PowerShell, Python,
  JavaScript, TypeScript, JSON, YAML, INI/TOML/.env/systemd, nginx, Dockerfile, XML/HTML, SQL,
  Markdown, CSS, PHP, Go, Rust, C, C++, C#, Java and diff/patch.
- Colors in the editor up to 40,000 characters, in the view up to 200,000 characters; larger files
  show plain text.

If you leave with unsaved changes, Vault-X first asks whether they may go. If the vault locks in the
meantime (or you reload the page), they stay **encrypted in this tab**: after unlocking the top
shows *Unsaved changes to …* with **Continue editing** and **Discard**. If you close the tab, they
are gone.

## Search

The search field (or **Ctrl+K**) searches the names and the content of all files, case-insensitive.
Per file you see up to five lines with their line number; a click opens the file on that line and
highlights it. A click on a line number highlights that line.

**Quick switcher (Ctrl+O**, or ⋯ > *Open file…*): type part of the name or path and press Enter.
Without a search term the recently opened files are at the top (on this device, newest first, not
the open file: Ctrl+O and Enter jumps back to the previous one), then the rest, last changed first.
For this the browser only keeps the ids of the last 30 (localStorage `vaultx.configs.recent`),
never paths or content. Arrow keys choose; a screen reader reads the choice.

## Versions

Every save keeps the previous version, the last **50** per file; renaming and moving also make a
version. **Versions** shows them, newest first:

- **Changes in this version**: what that save changed compared with the version before (red
  removed, green added, with line numbers and three lines of context).
- **Difference with now**: what changed since.
- **Compare with…** (from three versions): choose a second version in the list, the current one or
  another stored one. The difference always runs from the older to the newer of the two. The choice
  stays when you click another version on the left, so you can compare several versions in a row
  with the same one.
- **Full text**: the version itself, with colors.
- **Restore this version** makes a new version of that content; the current one stays in the list,
  so nothing is lost.

## Comparing two files

**⋯ > Compare with another file…** (from two files) opens the quick switcher without the current
file; choose the other one and press Enter. You see the difference between both, e.g. the nginx
config of two hosts: red is only in the first, green only in the second. **Swap** reverses the
direction, **Open <name>** opens the other file. Long lines wrap. The comparison happens in your
browser, the server does not see it.

## On two devices at once

Every save tells the server which version it is based on. If another tab or device saved the file
in the meantime, Vault-X saves nothing and you see *This file was saved elsewhere in the meantime*,
with:

- **View difference**: the version on the server (red) against your changes (green);
- **Save my version anyway**: your version becomes the newest, the other stays in the versions;
- **Discard my changes**: the server's version in the editor.

If you come back to the tab after at least 30 seconds, the page fetches what changed in the
meantime.

## Import and export

Menu **⋯** next to *+ Folder*:

- **Import files…**, **Import folder…** (with all subfolders) or **Import zip…**. Everything goes
  into the folder that is open. Hidden files such as `.env` and `.htaccess` come along.
- You first see what happens: new files, existing files with different content (those are
  **updated**, with the previous version in the history) and what does not come along. That way you
  simply import the same folder again after something changed on the server. Under **View
  difference per file** you expand each file to be updated: the changed lines (red removed, green
  new), before you click *Import*.
- Not imported: binary files (images, archives ...), files larger than 512 KiB and duplicates.
  Silently skipped: `.git`, `node_modules`, `__MACOSX`, `.DS_Store` and `Thumbs.db`.
- **Export everything (zip)**, or on a folder **Export folder (zip)**: the same folders, scripts
  starting with `#!` are executable (755), the rest 644, empty folders come along.
- On a file: **Download** (the file itself) and **Copy** (to the clipboard).

Putting a folder from a server into the vault, and back:

```bash
ssh root@proxy 'cd /etc && zip -qr - nginx' > nginx.zip      # then: Import zip…
unzip -o nginx-2026-12-08.zip -d /tmp/back && ls -l /tmp/back   # after Export folder (zip)
```

## Limits

| What | Limit | Why |
|---|---|---|
| One file | 512 KiB of text | Encrypted it stays one request under the 1 MiB nginx allows by default: no nginx or ClusterForge change needed |
| Versions per file | 50 | The oldest drops off |
| Import per request | 200 files and ~900 kB | The page splits large imports into batches by itself |
| Zip | 200 MiB unpacked | In the browser |

Only your own files: sharing with others (like a shared vault) is not possible yet, and the
Bitwarden apps do not see the configs (it is not a Bitwarden item type).

## What the server sees

Per file one EncString (type 2: AES-256-CBC with HMAC-SHA256, with your vault's user key) with the
path, the language and the content together, plus the id of the file. That id is also inside the
encrypted content: the server therefore cannot swap two files unnoticed. Otherwise only a revision
number and timestamps.

- Paths never go into the address bar (only the id of a file), so not into nginx logs or your
  browser history either.
- The audit log gets `vault.config.create`, `.import` (with the count, per batch of at most 200),
  `.trash`, `.restore` and `.delete`, without path or content. Saving itself is not in the audit
  log.
- **Exporting and importing** are in the audit log too, with counts only: `vault.config.export`
  (`count` files, `scope` *alles* or *map*) and after an import `vault.config.import.done`
  (`created`, `updated`, `unchanged`, `skipped`). That way you see when someone exported the whole
  Configs vault. An export happens entirely in the browser; the browser reports it afterwards, as
  Bitwarden reports a vault export. If reporting fails, the export simply goes ahead. See also
  [Audit log](audit.md#exports-and-imports-of-your-data) (emergency kit and notes do the same).
- **Sync with HomeCloud-X** includes the configs in the encrypted snapshot (the viewer on HomeCloud-X shows
  them under *Configs*, to copy or download), `verify-backup` counts them.
- **Empty vault** (*My vault* > *Apps, devices and security*) also wipes all configs.

## API

For the web interface (session or Authentik token); the content is always an EncString.

| Method and path | What |
|---|---|
| `GET /api/v1/me/configs` | All files and folders, also in the trash |
| `GET /api/v1/me/configs/usage` | Count, total size and the limits |
| `POST /api/v1/me/configs` | Create: `{id, content}` (the client chooses the id) |
| `POST /api/v1/me/configs/import` | Up to 200 at once: `{files: [{id, content}]}` |
| `POST /api/v1/me/configs/report` | Report an export or import for the audit log: `{event: "export", files, whole}` or `{event: "import", files, updated, unchanged, skipped}` (counts only) |
| `PUT /api/v1/me/configs/{id}` | Save: `{content, base_revision}`; 409 with `current` if someone else saved in the meantime |
| `POST /api/v1/me/configs/{id}/trash` and `/restore` | Into and out of the trash |
| `DELETE /api/v1/me/configs/{id}` | Permanently, with all versions |
| `GET /api/v1/me/configs/{id}/versions` | Previous versions, newest first |

## Plugin off

*Settings* > *Plugins* > **Configs vault** off: the menu disappears and the API answers 404. The
encrypted files stay in the database (and in backups); if you turn the plugin back on, everything
is back.
