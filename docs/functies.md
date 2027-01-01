# All features of Vault-X

An overview of what Vault-X can do, with a link to the guide for each part. This used to be in
README.nl.md; the README is short now (same structure as the English one).

Vault-X is a self-hosted password and secrets platform with Authentik as the identity source and
Nginx Proxy Manager integration: a vault for the official Bitwarden® apps (with shared vaults,
Sends and emergency access), encrypted notes, configs and links, and management of NPM and Authentik
for your homelab from one place.

All guides: [README.md](README.md). New? Start with
[getting-started.md](getting-started.md).

**Finding your way**

- The menu in groups (*Personal*, *Apps & access*, *People*, *Administration*) instead of one long list: a click on the name of a group folds it, the browser remembers that, and the page you are on always stays in view
- *Go to* (plugin `ga-naar`): `Ctrl+G` (`Cmd+G` on a Mac) or *Go to…* at the top of the menu opens a picker for every page you may see and for your apps; type a few letters and press Enter. What you opened last on this device comes first
- *My apps* with a search box (name or address) and favorites (plugin `apps-favorieten`): a star keeps an app first on My apps and in Go to, in every browser ([toegang.md](toegang.md#my-apps-for-every-user))
- A getting started guide for whoever gets an account, in English and Dutch, on the documentation site and linked from the checklist on *My vault* ([getting-started.md](getting-started.md))

**Plugins**

- A small core (vault, local login, Bitwarden API, users, organisations, audit, integrations) that is always on, and every other feature as a plugin you turn on or off under *Settings > Plugins*: NPM, Authentik, LDAP, SSO migration, SSO plugins, shared vaults, Send, emergency access, notes, Obsidian, Dataview-lite, Obsidian Bases, links, sync with HomeCloud-X, ...
- A plugin that is off disappears from the menu, returns 404 on its routes and skips its background task; nothing is deleted. `doctor` and the config export show which plugins are off. See [plugins.md](plugins.md)

![Settings > Plugins](img/plugins.png)

**Configs vault and SSH vault**

- *Configs vault* (plugin `configs-kluis`): configs, scripts and templates in folders, end-to-end encrypted with your vault key. Editor with syntax colours, versions (the last 50, compare any two versions), search in names and content, templates with fields `{{name}}`, import and export as zip with a diff per file, quick switcher Ctrl+O. The server sees no paths and no content ([configs-kluis.md](configs-kluis.md))
- *SSH vault* (plugin `ssh-kluis`): create SSH keys (Ed25519 or RSA 4096) or paste them in the web vault and link them to a server's login. The agent `vaultx-ssh-agent.mjs` keeps the keys in memory only ([ssh-kluis.md](ssh-kluis.md))
- *App secrets* (plugin `app-geheimen`, experimental, off by default): secrets per app and environment for servers, containers and scripts, end-to-end encrypted and separate from your personal vault. A read-only token per machine with an expiry date, chosen secrets and an optional IP limit, revoked at once. The command `vaultx-secrets.mjs` prints them, writes a `.env` with mode 0600 or starts a program with them, and uses the last encrypted copy when Vault-X is unreachable. Who read what and when, a notification for a new IP address, replacing with the old and the new value side by side, and importing a `.env` ([app-geheimen.md](app-geheimen.md))

**Notifications, expiry and health**

- Notifications to your phone via ntfy (plugin `ntfy`): what Vault-X itself sees, such as a local login from outside, a full export or a one-time link that was opened. Every notification has a fixed problem ID and closes with *Resolved*; ClusterForge reports the infrastructure. Never secrets or content in a notification ([ntfy.md](ntfy.md))
- *Expiry overview*: everything that expires (certificates, tokens, API keys, vault items) on one page, with reminders ([verloopoverzicht.md](verloopoverzicht.md))
- *Password health*: weak, reused and leaked passwords. The leak check uses k-anonymity, so neither Vault-X nor Have I Been Pwned ever sees a password; Vault-X never refuses a password either. Per item a *Change password* button (the site's change page) and merging duplicate items ([bitwarden.md](bitwarden.md#password-health))
- Recovery key to print: set a new master password if you forget it, without Vault-X being able to open your vault ([bitwarden.md](bitwarden.md#forgotten-master-password))
- One-time links: share a Send or a vault item through a link that works once, after which Vault-X deletes the content ([bitwarden.md](bitwarden.md#one-time-link-and-sharing-a-vault-item))

**Administration and security**

- *System status* (plugin `systeemstatus`, instance administrators only): the `doctor` checks in the web interface (database, migrations, Authentik, NPM, ...) and every node of the cluster with its commit. A node that lags behind stands out, without SSH ([bewaking.md](bewaking.md#in-the-web-interface-system-status))
- *House style*: an accent colour, a background and a logo for everyone, and dark or light per person ([configuration.md](configuration.md))
- Audit log in plain language: every action a short sentence with the details summarised; a test demands a sentence for every action the backend can write. Vault-X recomputes the chain itself every day and reports a changed row ([audit.md](audit.md))
- The 2026 Vaultwarden security advisories, each checked against Vault-X: none of them affects Vault-X directly ([vaultwarden-meldingen-2026.md](vaultwarden-meldingen-2026.md))
- Runbook for when the server is compromised: how you notice, what still protects your clients and what to do in which order, from shutting down to restoring from a dump ([runbook-server-overgenomen.md](runbook-server-overgenomen.md))
- Updates via ClusterForge with a preflight first (which migrations, what you must do and what is good to know) ([clusterforge.md](clusterforge.md))
- *About & updates* (Administration): the version running here and the newest one, the release notes per version, the self-update with **live output** while it runs, an explanation for ClusterForge users (so you do not damage the cluster) and the buttons to support Vault-X ([over-updates.md](over-updates.md))
- *Crash reports* (plugin `crashrapporten`, off by default): collect errors from the server and the web interface, without passwords, tokens or vault content; export as JSON and open a pre-filled bug report on GitHub per error ([crashrapporten.md](crashrapporten.md))

**Obsidian and sync with HomeCloud-X**

- Obsidian plugin *Vault-X Sync*: your Obsidian vault synchronised end-to-end encrypted with your Vault-X notes, so all your Obsidian plugins work; download via *Notes* > ⋯ ([obsidian.md](obsidian.md))
- In Vault-X itself: block references `^id`, inline footnotes, task states, ```` ```dataview ```` blocks (Dataview-lite), Bases (```` ```base ```` and `![[X.base]]`, as a table), Kanban boards (drag and tick off, add, rename, move and delete columns, the same Markdown as the Kanban plugin) and Excalidraw drawings (read-only, the export from Obsidian or a simple own rendering) as in Obsidian ([notes.md](notes.md))
- Sync with HomeCloud-X: now and then an encrypted, read-only snapshot of vaults and notes to HomeCloud-X, with a viewer in the browser, monitoring (dashboard, ntfy, `doctor`, metrics) and restoring into an empty Vault-X from the web interface ([media-sync.md](media-sync.md))
- Emergency kit: an encrypted Bitwarden export, optionally with your notes, plus a sheet to print ([bitwarden.md](bitwarden.md#emergency-kit))
- Export as `.zip` with attachments (like Bitwarden) or as `.json`, with or without a password, and import such an export (also from Bitwarden) back into the web vault, attachments included (plugin `kluis-export`, [bitwarden.md](bitwarden.md#exporting-and-importing-with-attachments))

**SSO plugins**

- Keep your own SSO scripts per app (the first: a *Sign in with Authentik* button on OPNsense) with version and status, and roll them out over SSH with a password you type per rollout and that is never stored; the app's regular login always keeps working ([sso-plugins.md](sso-plugins.md))

**SSO migration (homelab to Authentik)**

- "SSO migration" in the menu: per app from the catalogue how it signs in now (local, OIDC, LDAP, forward auth), the recommended method and the status (local, SSO active, local turned off)
- One break-glass account per app: the browser creates the password and stores it encrypted in your vault; the server never sees it
- Convert with a dry run first: OIDC provider and application in Authentik, or forward auth via NPM; never without a tested break-glass account, OPNsense always last
- Authentik LDAP outpost from Vault-X: provider, application, bind account with search permission only and outpost in one go, with a compose fragment, settings for OPNsense/TrueNAS and a test button for an LDAP bind
- Sign in to Vault-X with your Authentik account via LDAP (FR-606), next to OIDC, with the same group sync
- From outside (vaultx.example.com via NPM) Authentik only; password and LDAP login only on the home network, `?lokaal=1` on the LAN keeps working ([lan-login.md](lan-login.md))
- Clean-up list for Authentik: applications whose host is gone from NPM, applications without a sign-in in 90 days and providers without an application, with a link to Authentik (read-only)
- See [sso-migratie.md](sso-migratie.md) and [ldap-outpost.md](ldap-outpost.md)
- Network change: forward addresses in NPM moved to a new subnet in one go, with a preview and rollback ([netwerkwissel.md](netwerkwissel.md))
- My apps: a start page per user with only the apps Authentik lets you into ([toegang.md](toegang.md))
- Sign in via a header (`Remote-User`, `X-WEBAUTH-USER`, ...) on hosts behind Authentik, refusing the same header from outside ([header-login.md](header-login.md))
- Monitoring: reachability per proxy host and Authentik protection that disappeared outside Vault-X, on the dashboard ([bewaking.md](bewaking.md)); certificates that expire within 14 days; failed logins and denied access from Authentik
- Teams to Authentik: create and fill `vaultx:<org>/<team>` groups from Vault-X ([teams-authentik.md](teams-authentik.md))
- *Access*: a "who can get in where" matrix from the Authentik bindings and NPM, and who has no second factor in Authentik (administrators first) ([toegang.md](toegang.md))
- Roll back SSO per app (dry run, then remove the Authentik or NPM side), and a runbook for when Authentik is down ([runbook-authentik-plat.md](runbook-authentik-plat.md))

**Full NPM management**

- "Manage NPM" screen per connection: create, edit, enable/disable and delete proxy hosts, redirects, 404 hosts, streams, access lists and certificates (request Let's Encrypt or upload your own certificate)
- Every change first as a preview with checks; then Vault-X checks nginx and the host itself and rolls back on an error. Journal with "create again"
- *Security* tab: per proxy host see which NPM security settings are off (force TLS, HTTP/2, HSTS, Block Common Exploits) and turn them on in one go, with preview, check and rollback; HSTS only deliberately
- Your Advanced config (CSS theme, security headers, Authentik) stays intact: Vault-X blocks cannot be touched, removing protected lines asks for confirmation
- Tested against a real NPM 2.16.0 (also in CI). See [npm-beheer.md](npm-beheer.md)

**Vault-X Invuller (browser extension, `extension/`)**

- Own extension for Chrome, Edge and Firefox: fills in the username, password and TOTP code and presses Enter, also for two-step logins and apps without a form. Several matching logins: a choice menu. Can be turned off per item with `vx:enter = nee` or `vx:invullen = nee`
- The whole vault in the popup, like the Bitwarden extension (Dutch and English), signing in with and creating passkeys in the vault (plugin `passkeys`) and *Save in Vault-X?* in the page itself after a login. Download via the *Browser extensions* menu
- Unlock with fingerprint, Windows Hello or Touch ID; a notice after filling in a weak, reused or leaked password; a generator that follows the site's rules; and a warning when you type a vault password on another site (phishing)
- Search your logins from the address bar (`vx`), the vault in the browser's side panel, the verification code ready to paste after filling in, and a warning when you fill in on a page without https. What the extension reports about fills can be turned off per browser and cleared on *My vault*
- Strict: only on exactly the same host and port (or a host you entered yourself as an equivalent domain), no https item on http, never in a foreign iframe, one attempt per 30 seconds and a notice on a wrong password. Nothing in NPM or the apps
- Tested in Chromium with the real extension against the backend (also in CI). See [invuller.md](invuller.md)

**Read API for dashboards**

- `GET /api/v1/stats` with a personal API key: number of vault items per type, signed-in devices, sessions, users, apps from NPM, links and logins of the last 24 hours. Only counts, never content; the key cannot change anything and works nowhere else
- Create and revoke keys on your own account, with "last used"; CORS for your dashboard via `VAULTX_DASHBOARD_ORIGINS`. See [dashboard-api.md](dashboard-api.md)

**Links (like Linkwarden)**

- "Links" in the menu: bookmarks with title, description and tags, in nested collections with a colour, pinning, search (also in the text of saved pages, full-text with the snippet around the hit) and filtering by collection or tag, quick switcher Ctrl+O, renaming and merging tags, export as JSON
- Import from the Linkwarden export (JSON) and from Edge, Chrome or Firefox bookmarks (HTML), or straight from a Linkwarden database with `python -m app.cli import-linkwarden`, including the screenshots, PDFs, readable versions and full pages Linkwarden had already made. Importing again adds without duplicates
- Follow RSS and Atom feeds per collection (plugin `links-rss`, off by default): new items become links with tag `#rss`, with the text from the feed to search in
- Keep a readable copy (plugin `links-archief`, off by default): Vault-X fetches the page and keeps only the article text (no scripts, ads or external images), to read when the site is gone and to search in; by hand or automatically for new links
- Tested in Chromium (also in CI). See [links.md](links.md)

**Web vault**

- View and edit your items on My vault, like the Vaultwarden web vault: search, quick switcher (Ctrl+O, recently opened items first), folders, favourites, logins, notes, cards and identities, password generator, live TOTP codes (copy with `t` or ⏱️ in the list), custom fields, attachments and trash
- Earlier versions of an item (the last 50): see what changed, view one with secrets covered and restore it ([bitwarden.md](bitwarden.md#previous-versions-of-items-nothing-is-silently-lost))
- Everything is decrypted and encrypted in the browser, in the same format as the Bitwarden apps; two-step verification and the device list apply here too. See [bitwarden.md](bitwarden.md#web-vault-in-vault-x)
- Equivalent domains like Bitwarden (plugin `domeinen`): groups of domains or IP addresses that count as one site when filling in, also in the Bitwarden apps and the Invuller ([bitwarden.md](bitwarden.md#equivalent-domains))

**Vault: import, attachments, two-step verification and live sync**

- Import from the Bitwarden apps and `bw import` (e.g. your Vaultwarden export), with folders
- Attachments on items (up to 100 MB per file), encrypted by the app
- Website icons, fetched by Vault-X itself; private addresses only for your own apps from NPM and the catalogue
- Two-step verification for the apps with an authenticator app, recovery code and "remember me"
- Change the master password on My vault, also switching to Argon2id; all devices are signed out
- Live synchronisation: a change in one app shows up at once in the other (desktop, browser extension, web vault); signing out or deactivating closes the app immediately. Turn on "Websockets Support" in NPM on the Vault-X host
- The Bitwarden app on your phone: sign-in, second step, passkeys, sync, push notifications via the Bitwarden relay (plugin, off by default) ([bitwarden-gsm.md](bitwarden-gsm.md))
- Sign in to the Bitwarden apps through Authentik (*Single sign-on*, plugin `bitwarden-sso`, off by default): only with a linked account, your vault's second step still applies and you unlock with your master password ([bitwarden.md](bitwarden.md#signing-in-via-authentik-plugin-bitwarden-sso))
- Log in with device like Bitwarden (plugin `inloggen-met-apparaat`, off by default): on a device that signed in before, without the master password, after approval on another device with the fingerprint phrase; 15 minutes, one-time, the second step still applies ([bitwarden.md](bitwarden.md#login-with-device-plugin-inloggen-met-apparaat))
- Unlock the vault with a passkey like Bitwarden's *Log in with passkey* (plugin `kluis-passkey`, off by default): a passkey with PRF opens the web vault, Notes and the Configs vault without the master password; Vault-X never sees the key ([bitwarden.md](bitwarden.md#unlocking-with-a-passkey-plugin-kluis-passkey))
- All tested with the real Bitwarden CLI 2026.11.1 in CI. See [bitwarden.md](bitwarden.md)

**Regular accounts next to Authentik**

- Sign in with a username (or e-mail) and a Vault-X password, next to "Sign in with Authentik"
- An administrator creates regular accounts (no open registration), can make them administrator, and can also give an Authentik account a password: the same account and the same vault, with both logins
- Argon2id, temporary lockout after 5 wrong passwords, everything in the audit log; emergency access from the command line when Authentik is down
- Tested in Chromium (also in CI). See [accounts.md](accounts.md)

**Notes (like Obsidian)**

- "Notes" in the menu: Markdown notes with [[wikilinks]], backlinks, unlinked mentions, #tags (also nested), properties (frontmatter), callouts, tasks, footnotes, maths, Mermaid diagrams, code colours, embedded notes, canvases (JSON Canvas like Obsidian), a graph, daily notes, templates, bookmarks, quick switcher (Ctrl+O), command palette (Ctrl+P), find and replace in a note (Ctrl+F, Ctrl+H, also with regular expressions), selection to new note, random note and search
- End-to-end encrypted with your vault key: the browser unlocks with your master password, the server only sees encrypted text; locks automatically after 15 minutes
- For this vault: [[app:Name]] links to an app from the catalogue, ||secret|| stays blurred until you click, version history, trash, import of an Obsidian vault and export as zip
- Attachments: paste or drop an image or file into a note (`![[photo.png]]`); content and name are encrypted in the browser (max. 25 MB per file, 1 GB per user)
- Tested in Chromium (also in CI), including a check that PostgreSQL holds no plain text. See [notes.md](notes.md)

**Automatic login through Authentik (OIDC)**

- Per app in the catalogue "Set up automatic login": Vault-X creates an OIDC provider, application and group bindings for the app in Authentik
- Vault-X only connects to Authentik and NPM, not to the app itself: it shows the issuer, client ID and secret to fill in in the app (any app that speaks OpenID Connect)
- Preview first, rollback on an error, removing cleans up Authentik; client secret encrypted, viewing it is in the audit log
- Tested against a real Authentik 2026.8.3 in the browser, with a test app as OIDC client: already signed in to Authentik = straight into the app (also in CI). See [autologin.md](autologin.md)

**Creating the Authentik side automatically**

- "Protect with Authentik" in one step: Vault-X also creates the proxy provider (forward auth), the application and the outpost assignment in Authentik
- Access per host: members of the organisation, of one team, or all Authentik users, through the existing `vaultx:` group convention
- Existing providers for the domain are reused; if something fails, Vault-X rolls back both NPM and Authentik; removing cleans up what Vault-X created
- Works with an Authentik service account with limited permissions, no superuser token
- Tested against a real Authentik 2026.8.3 and NPM 2.16.0, with signing in in the browser (also in CI). See [npm.md](npm.md#6-creating-the-authentik-side-automatically)

**Authentik protection in NPM**

- Put Authentik forward auth on or off per proxy host with one button, following the official Authentik pattern for NPM
- A preview first: what Vault-X changes, the config before and after, and what blocks it (e.g. "Satisfy Any", an own `location /`)
- After writing, Vault-X checks the host itself; if nginx refuses the config or the host does not point to Authentik, Vault-X restores the previous config
- Journal of every change, and audit log; writing is off by default per connection
- Tested against a real NPM 2.16.0 (also in CI). See [npm.md](npm.md#5-putting-authentik-protection-on-a-host)

**Vault for the Bitwarden apps**

- Personal vault per Vault-X user, to use with the official Bitwarden apps, extensions and CLI
- Activate in Vault-X itself (after an Authentik login); the browser derives the keys, the server never sees the master password
- Login, sync, items (all types) and folders; trash; signing out devices
- Whoever is deactivated in Vault-X immediately loses access to their vault on all devices
- Replace your vault's encryption key (key rotation), with 7 days to undo. See
  [sleutelrotatie.md](sleutelrotatie.md)
- Tested with Bitwarden CLI 2026.11.1 (also in CI). See [bitwarden.md](bitwarden.md)
- Vault-X is not affiliated with Bitwarden, Inc.

**NPM connector and application catalogue**

- NPM connector: reads all proxy hosts from Nginx Proxy Manager, periodically and on request
- Recognises Authentik forward auth, access lists, known applications and `vaultx.*` labels in *Advanced*
- Application catalogue with a status per application (protected via Authentik, restricted, open, offline, ...)
  and warnings such as "Satisfy Any bypasses Authentik"
- See [npm.md](npm.md)

**Foundation**

- Login/logout through Authentik (OIDC, PKCE, back-channel logout)
- Users are created automatically; administrators and memberships follow the Authentik groups
- Multi-tenancy: organisations, teams, memberships with roles
- Append-only audit log with a SHA-256 hash chain per organisation
- Admin UI: dashboard, users, organisations, teams, audit
- OpenAPI documentation at `/api/docs` (instance administrators, after setting `VAULTX_API_DOCS=true`; the schema `/api/openapi.json` is always available to administrators)
- Docker Compose, and a guide for a Debian container without Docker
