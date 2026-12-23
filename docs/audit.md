# Audit log: search, export and retention

Every sign-in, change and refusal is in the **audit log** (page *Audit*). The log is append-only:
every row holds the SHA-256 hash of the previous row in the same chain (one chain per organization
and one for the instance). A database trigger forbids changing and deleting rows; **Verify chain**
recomputes the whole chain and shows the first row that does not match. Vault-X also does this by
itself, [every day](#verified-every-day).

## Column *What*

The table shows a short plain-language sentence per row with the details summarized, e.g.
*Export configs: 8 files, whole vault* or *Sign in with password: wrong password*. The technical
action (`vault.config.export`) is shown in small print below it; *Action prefix* filters on that.
For a failed or refused attempt the reason follows the sentence, for vault actions the client
(*via Edge extension*). Outcomes are called *succeeded*, *failed* and *denied*. Every action the
backend can write has a sentence, also those that only occur as *denied* (a test in
`backend/tests/test_audit_text.py` finds them in the code and fails when one is missing). Only a
row from an older or newer version can lack a sentence: the table then shows the code. The full
details are always under *view*. The CSV export stays technical (action and details as JSON).

## Exports and imports of your data

Exports and imports happen in the browser (the server never sees the content), but they are in the
audit log, with **counts only**, never titles, paths or content:

| Action | When | Details |
|---|---|---|
| `vault.export` | *Emergency kit…* or *Export…* in the web vault | `format` (`noodkit`, `json` or `zip`), `items`, `notes`, `attachments`, `versleuteld` |
| `vault.note.export` | *Notes* > ⋯ > *Export* (unencrypted zip) | `notes`, `attachments` |
| `vault.note.import.done` | after an import of notes | `notes`, `attachments`, `skipped` |
| `vault.config.export` | *Configs vault* > *Export (zip)* | `count`, `scope` (`alles` or `map`) |
| `vault.config.import.done` | after an import into the Configs vault | `created`, `updated`, `unchanged`, `skipped` |

The browser reports them when done (as Bitwarden reports a vault export). If reporting fails, the
export or import still goes ahead. A full export (whole Configs vault, all notes, emergency kit,
vault export) also sends an ntfy notification with priority 3, without a name (see
[ntfy.md](ntfy.md)). The server itself also writes `vault.note.import` and `vault.config.import`
per batch it creates, and on *Import…* in the web vault (or an import with a Bitwarden app)
`vault.import` with the number of items and new folders, plus `vault.item.create` for every item
with attachments.

## Export (CSV)

Button **Export (CSV)** on the *Audit* page: the same filters as the list (chain, action prefix,
outcome), newest first, at most 100,000 rows. Columns: id, time, organization, actor, action,
outcome, target, IP, user agent, request id, details (JSON) and hash. Excel opens the file
correctly right away (UTF-8 with BOM). Cells that start with `=`, `+`, `-` or `@` get a `'` in
front, so a spreadsheet never runs them as a formula.

Permissions as for searching: instance admins see everything, organization admins only their
organizations. Every export is itself in the audit log (`audit.export`, with the number of rows).

API (session or browser): `GET /api/v1/audit/export.csv?action=auth.&outcome=denied`.

## CSP violations

The web app sends a strict Content-Security-Policy: only scripts, styles and connections from
Vault-X itself. If the browser still blocks something, it reports that to Vault-X (`report-uri` and
`report-to` in the CSP, `POST /api/v1/csp-report`, without sign-in). In the audit log it shows up
as **`security.csp_violation`** (outcome *denied*), with:

- the directive (e.g. `script-src-elem`),
- the blocked source: only scheme and host (`https://somewhere.example`) or `inline`/`eval`/`data:`,
- the path of the page, without query or `#` part (a token or Send key could be in there).

Anyone can send such a report. That is why the same report reaches the audit log at most once an
hour, and at most 30 reports an hour per Vault-X process; the rest is not stored. Vault-X refuses
reports larger than 64 KiB.

What does a report mean?

- **After an update, for everyone**: probably a bug in Vault-X (a script or style the CSP does not
  allow). Report it, with the directive and the page.
- **A foreign host as source**: a browser extension writing into pages, or an attempt to inject a
  script. Look at the IP and user agent of the row.

Search: action prefix `security.` on the *Audit* page.

Whether the CSP and `Reporting-Endpoints` really reach the browser (and NPM does not add a second
CSP) is checked by `doctor` with the `proxy` check ([bewaking.md](bewaking.md#after-an-update-doctor)).

## Verified every day

Changing or deleting a row is only possible outside Vault-X, with access to the database and the
trigger disabled. To notice that even when nobody clicks **Verify chain**, Vault-X recomputes every
chain every day (backlog 198):

- Every node checks every hour, the first time 10 minutes after start, whether the last check is
  older than 24 hours. Only one computes at a time; the others skip.
- The check reads everything in one snapshot, so new rows or a cleanup during the check give no
  false alarm. If a chain looks broken, Vault-X recomputes it once more while holding that chain's
  lock before it reports anything.
- `doctor` and *System status* show the result as the `audit` check. They give **ATTENTION** when a
  chain is broken (with the first row number and why), or when the last check is older than 48
  hours. They never give an ERROR: a broken chain is evidence, not a reason to take a node out of
  the VIP.
- With the *ntfy* plugin, one notification *Audit log: chain broken* follows (priority 4), and
  *Resolved* as soon as the chain is correct again. The notification names no organization.

Recompute now (e.g. after restoring a dump):

```bash
set -a; . /etc/vaultx/vaultx.env; set +a; cd /opt/vaultx/backend
/opt/vaultx/venv/bin/python -m app.cli audit-check
```

A broken chain: follow [runbook-server-overgenomen.md](runbook-server-overgenomen.md). First keep a
dump and an export of the audit log, then find out since when.

## Retention

By default Vault-X keeps everything. **Advice: choose a period**, for example 365 days. Every sign-in and
every change adds a row, the table is in every backup, and the daily check reads the whole chain again.
How much room the audit log takes is in *System status* and `python -m app.cli doctor`, line
*databasegrootte*. With a retention period Vault-X cleans up older rows every night:

```bash
# /etc/vaultx/vaultx.env (in ClusterForge: extra environment variable)
VAULTX_AUDIT_RETENTION_DAYS=365
```

- At least **90 days**: Vault-X does not start with a shorter period, and the database trigger
  refuses to delete younger rows regardless. Changing rows stays forbidden at all times.
- Per chain, Vault-X first verifies the part that may go. If the chain is broken there, it deletes
  **nothing** (a cleanup must not erase the evidence of a change) and writes `audit.prune` with
  outcome *failure*.
- It keeps the hash of the last deleted row as a **checkpoint**. **Verify chain** starts there,
  so any change in what remains stays visible.
- Every cleanup is in the instance chain (`audit.prune`, with chain and count).

If you want to keep old rows before they go, export them as CSV first.

By hand (e.g. once, or to see what would go):

```bash
set -a; . /etc/vaultx/vaultx.env; set +a; cd /opt/vaultx/backend
/opt/vaultx/venv/bin/python -m app.cli audit-prune --days 365 --dry-run   # count only
/opt/vaultx/venv/bin/python -m app.cli audit-prune --days 365
```

`GET /api/v1/audit/retention` (instance admins) returns the period and the checkpoint per chain.
