# Crash reports (plugin `crashrapporten`)

Admin > **About & updates** > **Crash reports** keeps errors Vault-X did not catch, so you can view
them, export them or report them as a bug on GitHub. The plugin is **off by default**: turn it on with
*Turn on crash reports* on that page (or at *Settings > Plugins*). Off = nothing is kept.

## What goes in

- **Server**: an exception that no handler caught, so a 500 from the API. With the path (ids become
  `:id`), the method, the request ID (also in the backend log), the node and the traceback (files,
  lines and code, no local variables).
- **Browser**: an error in the web interface that nobody caught (`error`, `unhandledrejection`, or an
  error while drawing a page). With the page, the stack and the browser. Each error once per loaded
  page, at most 10, and at most 30 per user per hour. Vault-X does not count errors from browser
  extensions.

Equal errors (same source, kind, place and top lines of the stack) count together: you see how often
and when last. At most 500 reports; the oldest go first.

## What does not go in

No request bodies, cookies, headers (except the user agent) or query strings. Text that looks like an
email address, password, token, JWT, key, EncString or long hash is replaced by `[weg]` before it is
stored; in the message and the stack too. Nothing leaves Vault-X by itself: a report only goes out when
you export or report it.

## Export and report

- **Export (JSON)**: all reports with the version, commit and node, as
  `vaultx-crashrapporten-<date>.json`.
- **🐞 Report a bug on GitHub** opens the repository's bug form with the version filled in; **Report
  this on GitHub** on a report also fills in the title, what happened and the stack (shortened until
  the link fits, the end of the stack stays). You see everything on GitHub before you submit: check
  that nothing in it may not be public (such as a host name).
- **Delete** removes everything (in the audit as `system.crash_reports.clear`).

## API

| Method | Path | |
|---|---|---|
| GET | `/api/v1/crash-reports` | reports, newest first (instance administrators) |
| DELETE | `/api/v1/crash-reports` | delete everything |
| DELETE | `/api/v1/crash-reports/{id}` | delete one report |
| POST | `/api/v1/crash-reports/client` | a browser error (any signed-in user) |

The table `crash_reports` comes with migration 0084.
