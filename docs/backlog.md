# Vault-X backlog

Work list that is worked through item by item. Every item becomes its own
PR on top of the stack, with green CI (or local tests) and a row in the CHANGELOG. Finished items get
the PR number and stay listed; when the list runs out, a new round of at least 10 items follows.

Status: `[ ]` open, `[~]` in progress, `[x]` done (PR).

## Principle (1/12): Authentik and LDAP are an addition, not a conversion

Your ordinary Vault-X login (e-mail + password + MFA) must always keep working: for the extension,
when Authentik or the LDAP cluster is down, and also from outside (remote, 4G). Authentik stays
the default button; local login is always possible via "Sign in without Authentik". No new account
without confirmation for an unknown Authentik identity. And standalone: every integration can be configured in
Vault-X itself, not only via ClusterForge or the env file.

## Round 28 (28/12, after 0.9.10: finding your way, speed, docs; then the Invuller, the vault and NPM)

Open items of earlier rounds that belong to this round: 281 and 284 (done here), 307, 308 and 310 (done here, Vault-X
Invuller 0.9.22) and 285 (done here).

318. [x] (#579) **The menu in groups** (UX): an administrator had one list of 23 pages. Now *Personal*, *Apps & access*,
     *People* and *Administration*, each with a name that folds the group (kept per browser); a folded group still shows
     the page you are on, and a long menu scrolls that page into view. The links stay direct children of the menu, so a
     custom theme keeps working.
319. [x] (#580) **Go to: one picker for every page and app** (UX, plugin `ga-naar`): `Ctrl+G` or *Go to…* at the top of
     the menu; pages you may see (also *Apps, devices and security* and the SSO tabs) and, with My apps, your apps, which
     open in a new tab. Recently opened first (kept per browser, only keys). The picker and its texts load on first use.
320. [x] (#581) **My apps: search and favorites** (Authentik, plugin `apps-favorieten`): with 30 apps the page was one
     long grid. A search box from seven apps on (name and address), and a star per app; favorites come first on My apps
     and in Go to and are kept per account on the server (table `app_favorites`: user and app, nothing else).
321. [x] (#579) **Smoke test read the theme too early** (tests): after *Follow the system* the test read the style of the
     page at once, before the page had taken the saved style over; it now waits for it.
322. [x] (#589) **Vault: import from more password managers** (vault): the CSV of Dashlane, NordPass (also secure
     notes, payment cards and identities) and RoboForm, and a CSV of an unknown program by the names of its columns,
     with the window saying which column serves for what. A Firefox CSV brings the date of the last password change, a
     Bitwarden organization CSV its first collection as the folder.
323. [x] (#590) **Health: passwords that are old** (vault): *Old passwords* next to weak, reused and leaked: logins
     whose password has been the same for one, two, three (default) or five years, the oldest first. An overview only;
     Vault-X never refuses or expires a password.

## Check round 20/12 (no new features this week)

Since 20/12 jbogaert-labs/vaultx is the source repository (public: no secrets, internal addresses or names; the leak scan in CI
refuses them). Task: re-read the repository, fix bugs, improve security, review English/Dutch and
test intensively. The PR numbers below and in the changelog continue from #481; the PR number in jbogaert-labs is
mentioned too (those numbers collide with older rows and therefore cannot go in the *PR* column).

312. [x] **Fixes of 20/12 from the former development repository** (#477-#480, labs PR 8): last hard-coded Dutch texts,
     duplicate items with a passkey, raw translation keys, changelog 0.9.5.
313. [x] **CI, leak scan, dependabot and this work list moved to jbogaert-labs** (#481): `ci.yml` and the other workflows,
     `.github/scripts/leak-scan.sh` instead of the export check, `.release-allow`, `dependabot.yml`, this list.
314. [x] (#481, #483) **Four red e2e tests from the 0.9.1-0.9.5 code**: Invuller (*Unlock with fingerprint* in
     English in headless Chromium), notes-e2e vault (choice screen for an unknown Authentik account: the page
     did not follow the default language), notes-e2e notes (vaultx-notes is bilingual now: the test sets LC_ALL), sso-e2e
     (the Invuller showed the server's reason, now its own text per reason in its own language).
315. [ ] **Not Vault-X: `bw send -f` with Bitwarden CLI 2026.11.2** (*UploadSendFileError: builder error*): the SDK
     ignores the upload address and the CLI replaces `FormData`; the workflow *bitwarden-latest* is red because of it. Follow up
     with a newer CLI.
316. [x] (#485) **Shared collection from Links (`/gedeeld`) does not follow the visitor's language**: Send and a published
     note pick the browser's language (`setVisitorLocale`), this page stayed on the last chosen language or English.
317. [ ] **Flaky backend test: 401 "Sessie verlopen of ingetrokken" (session expired or revoked) right after login, only in the full run**
     (20/12: test_large_notes_links, test_link_members; green on their own). Find what revokes the session or makes the user
     inactive between two tests.

## Web check 13/12 (before going online): bug fixes only

Round 27 is paused until these items are fixed (281 done but not merged). Then one update.

286. [x] (#428) **Real visitor IP behind Cloudflare** (bug 5): the audit log, the sessions, the rate limits and the notifications
     show Cloudflare's address instead of the visitor's. Behind Cloudflare `CF-Connecting-IP` applies, only if
     the request really comes from a Cloudflare address.
287. [x] **SSO overview: the check returns 500 with 95 apps** (bug 1): *Works* stays on "checking…". Check in smaller
     chunks and show an error instead of waiting forever. (#429)
288. [x] **Configs vault: leak check returns 502** (bug 2): if the node cannot reach api.pwnedpasswords.com, report cleanly
     that the leak check is unreachable. (#430)
289. [x] **My apps does not recognise the linked Authentik account** (bug 4): whoever signs in via a linked Authentik account
     only sees the apps for everyone. Also access requests and team groups. (#431)
290. [x] **English: the page content stays Dutch** (bug 3): the menu is translated, the pages (e.g. *SSO overview*,
     *Users*, *Vaults*) not yet. Part 1 (#432): the whole SSO page (tabs, dialogs, badges, checks with a code
     from the server). Part 2 (#435): *Users*, the user page and *Vaults*, with translations that load per
     page. Part 3 (#440): the audit log (sentence per action, table, page *Audit*). Part 4 (#441): *My vault* > *Apps,
     devices and security*. Part 5 (#443): *My vault* > *Items*. Part 6 (#444): sharing, Sends (also the public page),
     emergency access and shared vaults. In between (#445): the SSH agent and the Obsidian plugin build again (shared
     vault code gets its texts from `i18n/core.ts`); (#446) the e2e helper for key rotation starts again. Part 7
     (#447): importing, exporting (also CSV and the explanation in the zip), the emergency kit (window, print sheet, file names) and
     the encryption messages. Part 8 (#449): the rest of *My vault* (unlocking Notes and Configs,
     locking, replacing the key, SSH keys, *× exposed*). The rest follows per group of pages, then the server's error messages
     and ntfy. Finished in 0.9.1 and 0.9.2 (#466-#469, #477, #479).

Pentest addendum 14/12 (deep rerun on d7e65ec): general items (headers, TLS, ports, firewall) are done by ClusterForge for
all apps; in Vault-X only what is specific. Cipher order and OCSP/CRL on the VIP come from the ClusterForge template.

291. [x] **No HSTS from Vault-X itself** (#433): the proxy in front sets it (NPM or ClusterForge), otherwise the browser gets two.
292. [x] **BREACH: no compression on responses with secrets** (#434): Vault-X itself only compresses the end-to-end encrypted lists;
     the rest gets `no-transform`, and the nginx site only compresses the static files.

Client apps 14/12 (test round 14/12): fixes only, test locally, merge without CI, own SHA and short test list.

293. [x] **Invuller: update channel and version check** (#439): updates.json (Firefox, signed with `update_url`) and a
     store-ready package for Chrome and Edge (a custom update.xml only works there via a policy on domain or
     MDM devices), and a notice in the extension (↑ on the icon, bar in the popup) when a newer version exists.
294. [x] **Prepare Firefox signing (AMO unlisted)** (#439): the workflow includes the update channel (input
     `update_url` or variable `INVULLER_UPDATE_URL`); the maintainer runs it once the AMO account and the keys exist.
295. [x] **sha256 for every separate download** (#438) (vaultx-notes, vaultx-ssh-agent, Obsidian plugin, extension) in the web interface,
     and `--version` and an update check in the CLIs.
296. [x] **vaultx-ssh-agent: keys with a passphrase** (#437) ask for the passphrase instead of being skipped silently;
     convert PuTTY keys (.ppk) or give a clear error.
297. [x] **Mark the Linkwarden phone app as experimental** (#436): in the window *Linkwarden extension*, the plugin and the docs.

Test installation 14/12, round 2 (fresh Debian 13 LXC following the README):

298. [x] **Installer builds by itself if the images cannot be pulled** (#448): `docker compose pull` gave *denied* because the
     images on GHCR were not public yet; now the script builds them from source (`build:` in `compose.yaml`).
     The command from the README (docs.jbogaert.be, org jbogaert-labs) only works after publication.

Invuller round 2 (test round of 0.9.7, 14/12): every item its own PR with a short test list, only in the
existing extension. Bug fixes first (299-304), then the new features (305-310), item 13 only as a design (311).

299. [x] **Default settings** (#450, item 5): clear the clipboard after 30 s, lock after 1 hour instead of 12 hours.
300. [x] **Per site fill automatically or only after a click** (#452, item 1): new sites after a click by default, with a
     Vault-X icon in the field.
301. [x] **Refuse a server address with http://** (#451, item 2), except localhost and 127.0.0.1.
302. [x] **Unlock with Authentik: the device half no longer in the browser profile** (#454, item 3): only in memory.
303. [x] **PIN that survives a restart** (#453, item 4): at least 6 digits, Argon2id, a maximum number of attempts.
304. [ ] **Small items** (item 6): clear the 2FA remember token on sign-out, bookmarks as an optional permission,
     clickjacking protection in Firefox, `strict_min_version` for Firefox for Android. Done in #456: the
     remember token, the bookmarks and Firefox for Android 142; in #465: clickjacking in Firefox (top layer).
     The other six items of the test report follow.
305. [x] **Weak, reused and exposed passwords** (item 7), with the leak check of your own Vault-X (k-anonymity). (#471)
306. [x] **Creating passkeys** (item 8), not only using them. (#471)
307. [x] (#584, #585) **Search from the address bar and a side panel** (item 9): omnibox `vx …`.
308. [x] (#586, #587) **Queue the TOTP code after filling in and warn when filling in on http** (item 10).
309. [ ] **Firefox for Android** (item 11).
310. [x] (#588) **Allow turning off insights** (item 12): which site was filled in when.
311. [ ] **Design proposal for modules** (item 13): *Send to media*, *Web archive* and *Jarvis*, off by default, with their own
     optional permissions and without access to the vault. Only the proposal, not built yet.

## Round 27 (13/12, self-written after round 26: security, vault, Authentik, cluster, Links, speed, translation)

275. [x] (#422) **Sessions: sign out one session, or all others** (security): in your sessions (and as admin in those of
     someone else) a *Sign out* button per session, and *Sign out all others* that keeps your current session. Before,
     only everything at once was possible.
276. [x] (#423) **Vault: warning for weak key derivation** (security, Bitwarden): if your vault is below
     Bitwarden's default (PBKDF2 below 600,000 iterations, Argon2id below 64 MiB), *My vault* says so, with
     a button that switches to Argon2id right away (your master password stays the same).
277. [x] (#424) **Vault: generate a username** (plugin `gebruikersnamen`, Bitwarden): next to a password also a
     username: a random word (with digits), a plus address (`you+abc@domain`) or a catch-all address
     (`abc@yourdomain`). Everything in the browser; in the generator and next to the field *Username*.
278. [x] (#425) **Access: who has not signed in to Authentik for a long time** (Authentik): active Authentik users without
     a sign-in in 90 days (or never), admins first, with whether they have a Vault-X account and a link to
     Authentik. Nothing changes; not service accounts, the *authentik Default Admin* with a remark.
279. [x] (#426) **System status: background tasks per node** (cluster): per task (NPM sync, feeds, link check, ntfy, ...)
     when it last ran, on which node, how long and whether it succeeded; `doctor` warns if a task of a plugin
     that is on has not run for a long time.
280. [x] (#427) **Links: import from Raindrop.io and Pocket** (Links): read the CSV export of Raindrop.io (folders, tags, notes,
     favourites) and of Pocket (tags, read), like the bookmarks and Linkwarden now.
281. [x] (#582) **Speed: smaller first download** (speed): the first download was at 141.9 of 145 KiB. The vault's
     encryption code (loaded at unlock), the forms of the catalog (the dashboard only needs the status badge), the code
     for emergency access (the checklist only needs its cache key) and the zip code of the notes export now load when
     needed: 132 KiB, and the budget goes down to 138.
282. [x] (#435) **Translate: Users and Vaults** (i18n): the admin pages *Users*, a user's page and
     *Vaults* in English and Dutch, without hard-coded texts in the code.
283. [x] (#468, #479) **Translate: System status** (i18n): *System status* with *Newer version*, the releases and the
     websocket repair in English and Dutch.
284. [x] (#583) **Docs site: getting started for users** (docs): a page in English and Dutch for whoever gets an
     account: activate the vault, connect a Bitwarden app, two-step verification, emergency access and the Invuller.
     `docs/getting-started.md` (was `aan-de-slag.md`) and `getting-started.nl.md`; the checklist on *My vault* links
     the page in your language.
285. [x] (#591) **NPM: certificates nobody uses** (NPM management): a filter for certificates without a host, with the
     expired ones first, and remove them in one go with a preview first (like every change in NPM management). Expired
     ones are ticked in advance; a certificate that got a host between the list and the removal stays.

## Round 26 (13/12, self-written after round 25: vault, speed, Authentik and NPM, System status, Links, docs)

265. [x] (#412) **Vault: notice for a new unlock passkey** (security): a passkey that opens the vault
     without a master password appears in the security notices at the top of *My vault* (name, IP, and whether it has
     been removed again) and via ntfy as a warning, without the name of the passkey or of whom. With tests that a new vault key
     and taking over emergency access remove the passkeys.
266. [x] (#413) **Vault: choose the lock time yourself** (Bitwarden): per browser choose after how many minutes without use the
     web vault, *Notes* and the *Configs vault* lock again (1, 5, 15, 30, 60 or 240 minutes; default 15, as
     before).
267. [x] (#414) **Speed: smaller My vault** (speed): rarely used cards and windows only load when you open them,
     so *My vault* stays well under its budget for what is still to come.
268. [x] (#415) **Authentik: app icons** (Authentik): an app Vault-X creates in Authentik gets the icon
     from the catalogue; a button sets it for existing apps without an icon. A custom icon in Authentik is
     kept.
269. [x] (#416) **Access: also sign out in Authentik when deactivating** (Authentik): whoever you deactivate in Vault-X can also
     be signed out everywhere in Authentik right away. Only if you tick it, and never for the *authentik Default Admin*.
270. [x] (#417) **System status: newer versions of Authentik and NPM** (plugin `updates`): besides Vault-X itself also which version
     of Authentik and Nginx Proxy Manager runs and whether a newer one exists.
271. [x] (#418) **System status: check for passkeys and security keys** (`doctor`): does the domain (rp-id) match
     Vault-X's address, does it run over https, and what about the extra addresses; with what to do if it does not match.
272. [x] (#419) **Links: import and export RSS feeds as OPML** (plugin `links-rss`): bring your feeds from another reader
     and export them back.
273. [x] (#420) **Docs: passkeys in Vault-X on one page** (docs): the kinds side by side (signing in to Vault-X, the vault's second
     step, unlocking the vault, passkeys in your vault for other sites), with what each can and cannot do.
274. [x] (#421) **Vault overview for admins: unlock passkeys** (admin): per user how many passkeys open the
     vault without a master password, next to two-step verification and security keys; never their names.

## Round 25 (13/12, self-written after round 24: cluster, Links, vault import, Authentik and NPM, Notes)

In between (bug fix, 13/12): [x] (#401) **Security bundle 13/12** from a light pentest on the VIP and
ClusterForge's hardening report: direct http to https, HSTS over https on the node, `Permissions-Policy`
and `/.well-known/security.txt`. ClusterForge's nginx template gets the same lines (docs/clusterforge.md).

254. [x] (#398) **System status: every node's clock** (cluster): every node measures, with its report every 5 minutes, how far
     its clock is off from the database's. From 5 seconds `doctor` (*klok*), *System status* and the
     dashboard say which node and what that breaks (two-step verification codes, Bitwarden app sign-ins), with
     what to do. Never *ERROR*.
255. [x] (#399) **Links: smaller first download** (speed): the sidebar views (Duplicates, Highlights, RSS, Check,
     Sharing) and the windows only load when you open them, so Links stays well under its budget for what is still to come.
256. [x] (#400) **Vault: import from your browser and other password managers** (Bitwarden): the CSV of Edge, Chrome, Firefox
     and Safari, and the CSV of Bitwarden, KeePassXC, 1Password and LastPass. Everything in the browser, with a preview first;
     what is already in your vault (same site, username and password) is skipped.

In between (13/12): [x] (#402) **Vault-X Invuller 0.9.6: copy verification code and *Copy all***:
a third button for the verification code in the list, and a fourth that puts username, password and code on
the clipboard one after another (every paste in a page queues the next; then, or after a minute, empty).

257. [x] (#403) **Notes: clean up unused attachments** (Obsidian): under *Attachments* **Clean up…** with the attachments
     no note refers to (also not from Canvas, Excalidraw or the frontmatter), with the size,
     tick and *Delete*. Everything in the browser; the server sees no names.
258. [x] (#404) **Links: reading list** (like Pocket and Wallabag): put a link on *Read later*, a view *Reading list*
     with what you have not read yet, and *Read* (also automatically when you read the readable copy to the end). New plugin.
259. [x] (#405) **NPM: maintenance page for a host**: *Maintenance* temporarily puts a host on a simple page (503 with
     *Retry-After*) with your own text, via a managed block with preview and rollback like the rest of *NPM management*;
     optionally your own LAN may still get through.
260. [x] (#406) **Links: share collections with users and teams** (Linkwarden): per collection members with *View* or *Edit*;
     *Shared with me* in the sidebar. Only the owner deletes the collection or shares it further. New plugin.
261. [x] **Access: invite someone via Authentik** (#407): an invitation link (one-time, with expiry date) with which someone
     creates an Authentik account themselves and is in the chosen team right away. The enrolment flow is in a blueprint an
     admin imports once (an expression policy is code: the token does not get that right); the link is never
     stored, logged or sent via ntfy. Plugin `uitnodigen`, off by default.
262. [x] **Links: save with the official Linkwarden extension** (#408, Linkwarden): Vault-X speaks the part of the
     Linkwarden API the browser extension uses (under `/api/linkwarden`), with its own key (`vxl_…`). Plugin
     `links-linkwarden`, off by default. The Linkwarden phone app uses much more of the API: a separate item if needed.
263. [x] (#409) **Notes: publish a note** (like Obsidian Publish): a note as a read-only page via a
     secret link; your browser puts the readable version on the server (the rest stays encrypted), with *Update*, *New
     link* and *Unpublish*. New plugin `notities-publiceren`, off by default.
264. [x] (#411) **Vault: unlock with a passkey** (Bitwarden *Log in with passkey*): a passkey with PRF
     (security key, Android, iPhone, Windows Hello where possible) unlocks the web vault, Notes and the Configs vault
     without the master password. The master password keeps working. New plugin `kluis-passkey`, off by default.

## Round 24 (13/12, self-written after round 23: highlights, Authentik and NPM, Obsidian, Linkwarden, admin)

New parts of the web interface get their text via `useT()` (en.json + nl.json, see docs/i18n.md). A small
change in a page that is not translated yet follows that page's style until its turn comes.

243. [x] (#382) **Links: highlights in Export and import, also from Linkwarden**: the export puts the highlights with
     their link, importing restores them without duplicates (also for another account), and the import from the
     Linkwarden database brings your Linkwarden highlights along (colour, note). Plugin off = not included, with a notice.
244. [x] (#384) **Links: search also finds your highlights**: the search bar also finds a link via the text or the note of a
     highlight, with the matching part shown with the link (like the snippet of a saved page now).
245. [x] (#385) **System status: how big is the database** (admin): a check `databasegrootte` in `doctor` with the total
     and the biggest tables (Links archives, attachments, versions), so you see where the space and the nightly
     dump go. Never *ERROR*.
246. [x] (#386) **Rolling back migrations with data in them** (test): a test puts a row in every table, rolls the last migrations
     back and up again, and checks that nothing blocks. Every update names an `alembic downgrade`; this makes
     sure that also works with data.
247. [x] (#388) **Protect: change the access of a protected host** (docs/npm.md *Not yet*): from all
     Authentik users to a team or organisation and back, without removing the protection. Vault-X only replaces
     its own group bindings on the Authentik application, checks afterwards and rolls back if it fails.
248. [x] (#390) **Links: find duplicate links** (cleaning up after imports): a view *Duplicates* with links that end up at the same address
     (without `utm_` parameters, `www.` or a trailing `/`), per group with collection and date, and
     *Merge*: tags, highlights and archives go to the link you keep.
249. [x] (#393) **Install as an app, and share to Links from your phone** (PWA): a manifest so the browser installs Vault-X as an
     app, and *Share > Vault-X* on Android opens *Add link* with address and title filled in.
250. [x] (#394) **Notes: edit properties as in Obsidian** (Properties): above the note a field per property
     according to its type (text, list, number, checkbox, date, date and time), with the types from `.obsidian/types.json` like
     Obsidian; add and remove. Only the frontmatter lines change.
251. [x] (#395) **Protect: several hosts at once** (docs/npm.md *Not yet*): tick hosts and protect them in one go with
     Authentik (same outpost and access), with the outcome per host; a host that fails is
     rolled back without touching the others.
252. [x] (#396) **Links: card view with preview image** (Linkwarden, docs/links.md *Not yet*): *List* or *Cards*;
     a card shows the preview image from the Linkwarden import, and with a new readable copy Vault-X also stores
     the page's image (`og:image`, small, with the same safe fetching as the icons).
253. [x] (#397) **Links: save a file as a link** (Linkwarden, docs/links.md *Not yet*): upload a pdf or image
     without an address; Vault-X stores it as an archive and shows it in the viewer. The Linkwarden import no longer skips such links.

## Round 23 (13/12, self-written after round 22: what ends up in the logs, dependencies, ClusterForge, Authentik, Obsidian, Linkwarden, Bitwarden)

231. [x] (#368) **Access log: search terms and domains from the address** (privacy): the access log also writes `q` from *Links*
     (what you searched for) and `/icons/<domain>/icon.png` (which sites are in your vault and your links). Those become
     `***`; the rest of the line stays. `docs/wat-ziet-de-server.md` says what is still in the log.
232. [x] (#370) **Database errors without values in the log** (privacy): on a conflict PostgreSQL puts the value in `DETAIL`
     (`Key (email)=(…) already exists`). Vault-X logs the error without that value (table and column stay), with a
     test per kind of conflict.
233. [x] (#367) **Update dependencies** (dependabot #360 to #365): FastAPI 0.166, SQLAlchemy 2.1.10, psycopg 3.3.10,
     pydantic-settings 2.16.4, pytest-asyncio 1.5; in the frontend marked 18.4.1 (rebuild the viewer's markdown bundle),
     vite 8.4.2 and small updates.
234. [x] (#371) **System status: does the venv match `requirements.txt`?** (ClusterForge): after an update with new versions
     every node must run `pip install`. A check `pakketten` in `doctor` compares the installed versions
     with `backend/requirements.txt` and names what does not match, with the command. Never *ERROR*, at most *ATTENTION*.
235. [x] (#372) **CI: authentik-e2e does not start if port 443 of the runner is taken**: that job's NPM container takes
     80 and 443 of the runner; once every so many runs 443 is taken and the job fails before the test. Other ports, like
     npm-e2e, or wait and report who holds the port.
236. [x] (#373) **Authentik: one file with all permissions Vault-X needs**: the cards on *Access*, *SSO migration*
     and *System status* each ask for their read permissions. One blueprint (`deploy/authentik/vaultx-rechten.yaml`) for a
     role with exactly those permissions, a table in `docs/toegang.md`, and a test that every permission the code names is in
     it.
237. [x] (#377) **Authentik: failed sign-ins per IP and user** (on *Access*): Authentik's reputation scores
     (which drop with every failed login), lowest first, with *Clear score*. That way you see who is trying to guess
     on Authentik. Without read permission the card says which permission is missing.
238. [x] (#374) **Web vault: unsecured websites** (report under *Health*), like Bitwarden's *Unsecured websites*:
     logins with an `http://` address, asking whether `https://` is possible. Everything in your browser.
239. [x] (#375) **Notes: calendar for the daily note** (plugin `dagnotitie`), like Obsidian's *Calendar* plugin: a
     month with a dot on every day with a daily note; a click opens or creates that day, with the same settings.
240. [x] (#380) **Links: highlights in the readable copy** (new plugin, on by default because everything stays in Vault-X), like *highlights* in Linkwarden:
     select text and highlight it, with a colour and a note; a list per link and search in the highlights.
241. [x] (#376) **Access: contents at the top** (UX): the page has about ten cards by now. A list with anchors
     at the top, and every card its own address (`/toegang#sessies`).
242. [x] (#378) **Links: speed with 10,000 links** (test), like 208 for the vault: searching, filtering and the first page
     within a fixed limit, with a fixed number of queries.

## Round 22 (9/12, self-written after round 21: what the server sees, notes, Authentik, Linkwarden, Bitwarden)

220. [x] (#349) **Access log: mask codes and tokens in the address** (security): uvicorn's access log writes the
     path with the query. Besides `access_token` (already masked) it also contains the login-with-device code
     (`/api/auth-requests/<id>/response?code=`), Authentik's OIDC code (`/auth/callback?code=&state=`) and the
     Bitwarden SSO code. `code`, `token` and `state` also get `***`, with a test per kind.
221. [x] (#350) **New `VAULTX_SECRET_KEY`: what still works?** (docs bug fix + test): `docs/backup.md` said all
     Bitwarden apps must sign in again, but refresh tokens and sessions are stored as hashes in the database and
     survive a new key. A test that replaces the key and checks what keeps working (apps via their
     refresh token, sessions, unlocking with Authentik) and what must be redone (Integrations, NPM, automatic login,
     LDAP bind, second step, CLI key), and the docs (`backup.md`, `wat-ziet-de-server.md`) aligned with it.
222. [x] (#351) **`verify-backup`: check all end-to-end parts**: the check *versleuteling* (encryption) only checked vault items
     and keys. Also notes (with versions and attachments), the Configs vault, Sends, the Vault-X profile,
     emergency access, organisation keys, collection names and unlocking with Authentik: everything must be an EncString.
223. [x] (#352) **Notes: fetch only what changed** (API): `ETag` and `304` on the list of notes and attachments, and
     `?since=` with only the changed notes and the ids of what is permanently gone. Vault-X Sync requested the whole
     list every 5 minutes (5000 notes: megabytes, even if nothing changed).
224. [x] (#353) **Vault-X Sync (Obsidian) uses the incremental sync** (223), falling back to the whole list with an older
     Vault-X.
225. [x] (#354) **Web vault: where can two-step verification be turned on?** (new plugin, off by default), like Bitwarden's *Inactive
     two-step login* report: Vault-X fetches the public list of 2fa.directory weekly; the web vault
     compares it in your browser with your logins without a TOTP key. The server does not see which sites are in your vault.
226. [x] (#355) **Links: share a collection via a secret link** (new plugin, off by default), like Linkwarden's public collections:
     a page without login with titles, addresses, descriptions and tags, with expiry date,
     revocation and a line in the audit log. Not indexed by search engines.
227. [x] (#356) **Authentik: recovery link for a user** (on *Access*, instance admins): a one-time Authentik link
     to reset password or second factor, shown once to copy, never
     stored or logged. Without a recovery flow in Authentik the card says what is missing.
228. [x] (#357) **Authentik: apps without a second factor**: per application in Authentik whether the sign-in flow asks for a second factor;
     apps where a password is enough are at the top. Read only; missing read permissions are named.
229. [x] (#358) **Notes: daily note** (new plugin), like *Daily notes* in Obsidian: a button *Today* creates or opens
     today's note in a folder of your choice, with a template; the same settings as Obsidian's plugin,
     so Vault-X Sync and Obsidian use the same note.
230. [x] (#366) **Accessibility and keyboard across rounds 21 and 22**: axe and keyboard navigation in the e2e tests for the
     selection bar and *Broken* in Links, the cards on *Access*, the shared collection and the daily note. *axe found nothing;
     but: dialogs had no name (now their title) and a button that is disabled during its request lost the focus
     (`frontend/src/focus.ts`: back on the button, or to the field or heading that follows).*

## Round 21 (9/12, self-written after round 20: bug fix, Linkwarden, Authentik, ClusterForge, tests and docs)

209. [x] (#337) **Web vault: after Ctrl+O `u` and `p` sometimes do not work** (bug fix): the web vault puts the focus on the chosen item
     with a `setTimeout`, but the quick switcher returns the focus to the search field when closing. If the latter
     wins, `u` types a letter in the search field instead of copying the username (seen once in CI
     in #332). Set the focus deterministically after closing, with a test that forces it without luck.
210. [x] (#338) **Links: several links at once** (plugin `links`), like Linkwarden: tick links (also with Shift) and
     move them to a collection in one go, add or remove tags, or delete. One API call with a
     check per link, one line in the audit log.
211. [x] **Invuller: save a page in Links** (#339): in Vault-X Invuller's context menu and popup *Save in Links*
     with collection and tags, and *already in Links* if the address is already there. Replaces Linkwarden's
     browser extension. Only with the plugin `links` on; with the Invuller's token (also without Authentik).
212. [x] **Authentik: view and sign out active sessions** (#340) (on *Access*, instance admins): per user the
     sessions in Authentik (last used, IP address, browser, expires), with *Sign out* per session or all of
     that user. In the audit log; if the token lacks the permission, Vault-X says which.
213. [x] **Authentik: tokens that never expire** (#342) (on *Access*, read only): API tokens and app passwords without
     an expiry date or with an expiry date far away, with the owner and a link to Authentik. Tokens Authentik
     manages itself (outposts) are not listed.
214. [x] **System status: Authentik outposts healthy and up to date** (#343): a check `outposts` that per outpost (proxy and
     LDAP) checks whether every instance had contact in the last minutes and runs the same version as Authentik.
     Never an ERROR, at most *attention*.
215. [x] **Links: find broken links** (#344, new plugin `links-controle`, off by default): once a week Vault-X checks with
     the secure fetch whether every link still answers, and shows a filter *Broken* (404, 410, unknown host,
     unreachable three times in a row). Nothing is deleted automatically; only the host in the audit log.
216. [x] **Preflight: announce long migrations in advance** (#345): a migration can say which tables it scans completely;
     the preflight counts the rows and says e.g. *0068 builds an index over 12,345 links: expect a few
     seconds*. That way you know in ClusterForge how long the first node is busy after an update.
217. [x] **Tests: Bitwarden CLI after a key rotation** (#346, CI): after a rotation in the web vault the CLI is signed out, and after
     signing in again it decrypts all items, folders and attachments with the new key.
218. [x] **Tests: 5000 notes and 5000 links** (#347): like 208, a time and size limit for the list and sync of Notes
     and for the list and search (also full-text) in Links.
219. [x] **Docs: what does the server see?** (#348, `docs/wat-ziet-de-server.md`): per part what is end-to-end encrypted
     (vault, notes, Configs vault, Sends), what Vault-X does read (Links and saved pages, audit log, apps,
     settings) and what ends up in ntfy notifications, logs and backups.

## Round 20 (8/12 late, self-written after round 19: Authentik and NPM, key rotation, Linkwarden, integrity)

198. [x] (#323) **Check the audit chain every day**: a background task checks every chain of the audit log every day
     (like **Check chain**) and stores the result. `doctor` and *System status* get the check `audit`
     (*attention* if a chain breaks or the last check is older than 48 hours, never an error), and a broken
     chain gives one ntfy notification (priority 4, fixed problem ID, *Opgelost* (resolved) as soon as it is correct again).
199. [x] (#324) **NPM: fix security per proxy host in one go** (plugin `npm`): besides *TLS not enforced*
     also *HSTS off*, *HTTP/2 off* and *Block Common Exploits off* per host; in *NPM management* a list of what
     is missing, ticks per host and one preview for all, then apply with the existing check,
     rollback and the journal. A host that is deliberately set that way can be marked (`# vaultx.hardening = nee`). HSTS
     only with an explanation about http on the LAN.
200. [x] (#326) **Authentik: who has no second factor?** (on *Access*): the active Authentik users without
     TOTP, WebAuthn or another MFA device, admins first, with a link to the user in Authentik.
     Read only. If the token lacks the permission to read devices, Vault-X says which permission.
201. [x] (#327) **Authentik: clean-up list** (on *SSO migration*): applications whose host is no longer in NPM,
     providers without an application and applications without a sign-in in 90 days (from the events), with a link
     to Authentik. Read only; Vault-X's provider and Authentik's built-in ones are never in it.
202. [x] (#329) **Key rotation of the user key, the server** (backlog 48): one endpoint that replaces everything encrypted with the user key
     in one transaction (items and their attachment keys, folders, Sends, the private key,
     emergency access, notes and the Configs vault). Refuses if anything is missing or extra (every id exactly
     once). Signs out all devices, revokes the unlock devices and open *Login with device* requests,
     and keeps the old version for 7 days for *undo* (or until you wipe it).
203. [x] (#330) **Key rotation, the web vault**: with *Change master password* a tick *Also replace my encryption
     key* (like Bitwarden). The browser decrypts everything, encrypts it with a new key,
     checks the result and only then sends it. The fingerprint phrase stays (same key pair). Emergency access
     gets the new key for every trusted person. e2e with a Bitwarden client that reads everything afterwards.
204. [x] (#331) **Key rotation: the rest and the docs**: Invuller and Vault-X Sync ask cleanly to sign in again after a rotation
     instead of an error; `docs/bitwarden.md` (known limitation removed) and
     `docs/runbook-server-overgenomen.md` (step 8 with rotation instead of a new vault).
205. [x] (#332) **Links: keep a readable copy** (new plugin `links-archief`, off by default), like Linkwarden: per link
     **Save** fetches the page with the secure fetch, keeps only the readable text (titles,
     paragraphs, lists, links; no scripts, styles or external images) and shows it in the link. Optionally
     automatic for new links. At most 2 MB per page.
206. [x] (#333) **Links: search in saved pages**: the Links search field also finds words from the readable copy
     (PostgreSQL full-text), with the snippet of text around the hit.
207. [x] (#334) **Web vault: export with attachments** (`.zip`, like Bitwarden): the JSON export plus the attachments, decrypted
     in the browser; with a password the JSON stays encrypted. Importing into Vault-X also reads such a zip.
208. [x] (#335) **Sync with 5000 items: time limit in the tests**: `/api/sync` and `/api/ciphers` with 5000 items and 200 folders
     within a fixed time and size (backend test), so the Bitwarden apps stay fast with a large vault.

## Round 19 (8/12, self-written after round 18: Bitwarden parity, Obsidian, LDAP, speed)

188. [x] (#312) **Web vault: verification codes** (plugin `verificatiecodes`, on by default), like *Verification codes* in the
     Bitwarden phone app: one overview with the current code of every item with a TOTP key, the remaining
     seconds, search and copy with one click or `Enter`. An item that asks for the master password shows
     its code only after the master password.
189. [x] (#313) **System status: check LDAP login** (check `ldap` in `doctor` and System status): if LDAP login is
     on, Vault-X checks whether the outpost answers, whether the service account can bind and search, and whether Authentik
     reports the outpost healthy. Never ERROR: ATTENTION with what is wrong, INFO if LDAP login is not used.
190. [x] (#314) **Web vault: fast with 5000 items**: measure how long opening, searching and another filter take with 5000
     items (e2e with a time limit); if the list then shows too much at once, only what is in view (virtual
     scrolling), keeping keyboard, selection and screen reader.
191. [x] (#315) **Notes: Obsidian Kanban boards** (plugin `kanban`, on by default, requires *Notes*): a note
     with `kanban-plugin: basic` in the frontmatter shows as a board (columns = `## ` headings, cards =
     `- [ ]` lines), like Obsidian's Kanban plugin. Dragging and ticking writes the markdown back in
     the same format, so Obsidian opens the board unchanged.
192. [x] (#316) **Equivalent domains** (plugin `domeinen`, on by default), like Bitwarden: your own groups of domains
     that count as one site when filling in (e.g. `example.com` and `192.168.1.160`), managed in the
     web vault, via `GET/PUT /api/settings/domains` and the sync to the Bitwarden apps, and also in the Invuller.
193. [x] (#317) **Links: follow RSS feeds** (plugin `links-rss`, off by default), like Linkwarden: per collection one or
     more feeds; Vault-X fetches them every hour with the same secure fetch as archiving, adds new
     items as links with tag `rss` and archives them like an ordinary link.
194. [x] (#318) **Login with device, the server** (plugin `inloggen-met-apparaat`, off by default), like Bitwarden and
     Vaultwarden: a new device requests sign-in, a device where you are already signed in approves, and
     the user key travels encrypted for the new device's public key. `/api/auth-requests`,
     signing in with `authRequest`, the real answer to `knowndevice`, notifications to your other devices,
     valid for 15 minutes, one-time, rate limits and audit.
195. [x] (#319) **Login with device, approving in the web vault**: a request appears at the top of the web vault with
     device, IP address, time and the fingerprint phrase (the same as on the new device), with *Confirm* and
     *Deny*. Docs and an e2e with a Bitwarden client that signs in this way.
196. [x] (#320) **Notes: show Excalidraw drawings** (plugin `excalidraw`, on by default, requires *Notes*):
     `![[drawing.excalidraw]]` and `.excalidraw.md` show the drawing, read only: the SVG or PNG that
     Obsidian Excalidraw stores along with it, otherwise a simple own rendering of shapes, arrows and text.
197. [x] (#321) **Runbook: has the server been compromised?** (`docs/runbook-server-overgenomen.md`): how you notice it,
     what still protects the clients then (KDF minimum, MAC, fingerprint phrase) and what you do: sign out devices,
     change the master password, renew the integrations' keys and tokens, review the audit and
     restore from a dump.

## Round 18 (8/12, self-written after round 17: Authentik for the Bitwarden apps, updates, quality)

177. [x] (#300) **Bitwarden apps: sign in via Authentik, the server** (backlog 49; plugin `bitwarden-sso`, off by
     default). *Single sign-on* (SSO) in the Bitwarden apps as with Bitwarden and Vaultwarden 1.35+:
     `GET /identity/sso/prevalidate`, `GET /identity/connect/authorize` (PKCE S256, a fixed
     return URL per kind of app: extension `/sso-connector.html`, desktop and CLI `http://localhost:8065-8070`
     or `bitwarden://sso-callback`, phone `bitwarden://sso-callback`), Authentik via the existing callback
     (no new redirect URI in Authentik), its own one-time code of 10 minutes and
     `grant_type=authorization_code` on `/identity/connect/token`. Only a **linked** Authentik account
     (never a new account), the vault's second step still applies and the master password is still needed
     to unlock. Local login does not change. *My vault* > devices shows how an app signed in.
178. [x] (#302) **Bitwarden apps via Authentik: the extension, the desktop app and the CLI.** `/#/sso` in the web app
     (redirects to `/identity/connect/authorize`) and `/sso-connector.html` (gives the code to the
     extension, like Bitwarden's web vault). e2e: `bw login --sso` against a fake Authentik, then
     `bw unlock` and `bw list items`; the connector page with a simulated extension. Also
     `POST /api/organizations/domain/sso/verified`: the apps fill in the SSO identifier (`vaultx`) themselves.
179. [x] (#303) **Bitwarden apps via Authentik: `doctor` and docs.** Check `bitwarden-sso` (plugin on but
     Authentik login not configured or not on the public URL); `docs/bitwarden-gsm.md` and
     `docs/bitwarden.md`: *Single sign-on* in every app (SSO identifier free to choose, e.g. `vaultx`).
180. [x] (#304) **Review Bitwarden's own security advisories (server and clients, 2025-2026)**, like #274
     for Vaultwarden: what affects Vault-X, with a test where possible. `docs/bitwarden-meldingen-2026.md`; CI
     installs the CLI without scripts and only what has been on npm for 3 days; Invuller 0.9.2 against clickjacking.
181. [x] **Web vault: clone an item** (#305), like Bitwarden: ⋯ > *Clone* opens a new item with the same content;
     passkeys and attachments do not come along (with a notice), the password history neither.
182. [x] **Web vault: generator history** (#306), like Bitwarden: the last 100 generated passwords
     and phrases, encrypted with your user key and only in this browser, with copy and *Clear*.
183. [x] **After an update: "New in this version"** (#307) on System status and a notice on the dashboard for
     admins: the rows from `CHANGELOG.md` since the previous version this Vault-X ran, with *On
     update* and *Seen*. That way you see after an update via ClusterForge what is new and what you can test.
184. [x] **System status: is there a newer Vault-X?** (#308) (plugin `updates`): the commit on `main` on GitHub,
     the PRs it adds (from GitHub's `CHANGELOG.md`), migrations and *To do*, and the commit to set in
     ClusterForge. Only when an admin looks, cached for an hour; GitHub down = nothing wrong.
185. [x] **Tests: no DeprecationWarnings from our own code** (#309) (pytest turns them into errors for `app.*`), and
     Alembic gets `path_separator = os` (now the only warning from our own configuration).
186. [x] **Frontend lint without warnings** (`--max-warnings 0` in CI): *Links* no longer computes the columns
     on every render; the deliberate exceptions get a line of explanation.
187. [x] **Web vault: fingerprint phrase when confirming a member and for emergency access** (#311) (from 180, ETH Zürich
     BW01/BW09), like Bitwarden: the five words of the member's public key (the same as in their
     Bitwarden app under *Account* > *Fingerprint phrase*), to compare before the shared vault's key
     or the emergency access is encrypted for them.

## Round 17 (8/12, self-written after round 16: security, nginx and NPM, Bitwarden parity, UX)

166. [x] **Vaultwarden 1.37.4: unconfirmed and revoked members (CVE-2026-95814).** (#287) Vaultwarden up to and including
     1.37.3 did not look at the member's status for access to collections: whoever was not confirmed yet or
     revoked could read, change and delete items of the shared vault. In Vault-X only a
     stored organisation key gives access; a test pins that for sync, items, attachments, sharing,
     collections and export (member without key, deactivated account). The other advisories of 1.37.4 and
     1.37.5 reviewed again in `docs/vaultwarden-meldingen-2026.md`.
167. [x] **`doctor`: check the nginx in front of Vault-X** (#288) (check `proxy`): via the public URL check whether Vault-X
     sees the scheme `https` (`X-Forwarded-Proto`, #84), whether the CSP passes `report-uri` and `Reporting-Endpoints`
     (#119) and whether there are not two CSP headers (NPM and the nodes). That way the admin sees the open items
     without SSH. Never *ERROR*.
168. [x] (#293) **Shared vault: archive per person**, like Bitwarden: archiving an item of a shared vault
     only hides it for you (`archivedDate` per user in the sync). Before, it gave a
     notice and changed nothing (#279).
169. [x] **Web vault: `t` copies the TOTP code** (#289) of the selected item, like `u` and `p`.
170. [x] **Links: Ctrl+O** (#290) opens a link by title, address or tag, with the recently opened at the top (shared
     quick switcher, only ids in localStorage), like in Notes, the Configs vault and the web vault.
171. [x] **SQL count also for Links, Notes and the Configs vault** (#291): the lists the web app fetches
     must not grow with the number of links, notes, files or versions (like #281 for the vault).
172. [x] **Frontend: guard the size of the start bundle** (#292): CI fails if the first JavaScript exceeds a limit
     (now 136 kB gzip); Mermaid, KaTeX and Cytoscape stay separate chunks that only load when you need
     them.
173. [x] (#296) **Notes: show Obsidian Bases (`.base`)** as a table: global and per-view `filters` (`and`/`or`/`not`,
     `file.hasTag`, `file.inFolder`, `file.hasLink`, comparisons on properties), `order`, `groupBy`
     and `limit`, read only. What Vault-X does not know is shown with an explanation instead of an error.
174. [x] (#294) **System status: repair websockets in NPM with one click.** With *npm … websockets ATTENTION* a button
     that puts the block `location /notifications/hub` as a managed block in *Advanced* of the Vault-X host, with
     NPM management's preview, check and rollback (#44). Only on an admin's click.
175. [x] (#297) **Docs: the Bitwarden apps on your phone** (Android, iOS): server URL, second step, passkeys, what happens without
     push (pull to sync) and why Authentik does not take part there (local login).
176. [x] (#298) **Mobile apps: push via Bitwarden's relay** (plugin `push`, off by default). Vault-X stores the apps'
     push token (accepted and thrown away before, #278) and reports changes via Bitwarden's relay
     (US or EU), with an installation id and key from bitwarden.com/host that the admin sets in *Integrations*. Without
     id and key nothing goes out.

## Round 16 (8/12, self-written after round 15: security, Bitwarden parity, homelab, UX)

155. [x] **CI: weekly audit of the dependencies.** (#282) `pip-audit` on `backend/requirements.txt` and
     `npm audit` on every package (frontend, e2e, obsidian-plugin), every week and startable by hand.
     Dependabot alerts are off in the repo; this way a known vulnerability still stands out (a
     failed scheduled run makes GitHub send a mail). Not on every PR, so a new advisory does not block an
     unrelated PR.
156. [x] **Shared vault: whoever you remove also loses the key.** (#277) If an admin removes someone
     from the organisation in Vault-X, their stored organisation key disappears too; if they come
     back, an admin has to confirm them again, as with Bitwarden. A group sync from
     Authentik leaves the key (otherwise everyone would have to be confirmed again after every hiccup).
     Follows from the design choice in `docs/vaultwarden-meldingen-2026.md`.
157. [x] **Prelogin: an unknown address cannot be told apart by its KDF.** (#276) Before, an unknown
     address always got PBKDF2 with the defaults, and an account with Argon2id stood out among them.
     Like Bitwarden: an unknown address gets fixed settings derived from the address
     (HMAC with the server key), sometimes PBKDF2 and sometimes Argon2id.
158. [x] **Notes: compare versions** (#283) like in the Configs vault: *Changes in this version*,
     *Difference with now*, *Compare with…* and *Full text* (before, the version history only showed the
     rendered text of a version).
159. [x] **Sync without N+1.** (#281) A test counts the SQL statements of `/sync` with 1 and with 40 items
     (personal, from an organisation, with attachments, folders and Sends): the number must not
     grow. What grows anyway is batched.
160. [x] **`doctor` and System status: check live sync via NPM.** (#280) Vault-X's own proxy host
     without *Websockets Support* in NPM gives *ATTENTION* with the solution (the 404s on
     `/notifications/hub` in the log). A probe via the public URL also sees an nginx in between that
     drops the upgrade.
161. [x] **Configs vault: compare two files.** (#284) In the ⋯ menu *Compare with another file…*,
     with the quick switcher to choose the other file (e.g. the nginx config of two hosts).
162. [x] **`doctor`: check Vault-X's OIDC provider in Authentik** (#286): the redirect URI of
     `VAULTX_PUBLIC_URL`, the scopes and an e-mail mapping that passes `email_verified` (#82). Without
     read permission on providers: *INFO*, never *ERROR*.
163. [x] **Web vault: Ctrl+O opens an item** (#285) by name, username or website, with the recently
     opened items at the top, just like in Notes and the Configs vault (shared quick switcher, only
     ids in localStorage).
164. [x] **Bitwarden API: what the 2026.11 apps call and Vault-X does not know.** (#278) Lay the paths of the
     official CLI and extension next to Vault-X's routes; what an app really needs (e.g.
     `POST /accounts/verify-password`) is added, the rest is listed with a reason in `docs/bitwarden.md`.
165. [x] **Archiving from the Bitwarden apps.** (#279) The 2026 apps show *Archive* on every item for whoever has
     premium (Vault-X reports premium, otherwise TOTP and attachments disappear), and `bw archive item` exists.
     `PUT /api/ciphers/archive` and `/unarchive` returned 404. Store per user like Bitwarden,
     `archivedDate` in the sync, and the web vault and the Invuller leave archived items out of
     the list and filling in (found with 164).

## Round 15 (8/12, self-written after round 14: CI, security next to Vaultwarden, ClusterForge)

145. [x] (#266) **CI: time limit per job.** No job had `timeout-minutes`: a stuck e2e test
     then holds its runner for up to 6 hours, and with 20 runners at once (free plan) the rest of the
     queue waits, main too. Every job gets a generous limit (the slowest takes about 8 minutes); a test guards
     it for every workflow.
146. [x] (#267) **e2e: `ws` 7.5.14** (GHSA-37g9-w4hg-h9qr, memory blow-up via automatic pongs) in the
     e2e tests' SignalR client. Tests only, but `npm audit` must be empty again.
147. [x] (#268) **2FA *remember* lapses on every change of the second step** (authenticator replaced or
     removed, security key added or removed, recovery code used), like Vaultwarden 1.37.3. Before, it only lapsed
     on a new password, turning on 2FA, *Sign out everywhere* or a revoked
     device.
148. [x] (#269) **Prelogin: limit per IP address**, like Vaultwarden 1.37.3: `/identity/accounts/prelogin` can be
     queried without login. And the per-IP counter forgets addresses without recent attempts, so
     memory does not keep growing.
149. [x] (#270) **Preflight: *to do* and *good to know* separately.** A row with *nothing. The nodes report
     by themselves…* or *nothing (on by default)* counted as *asks something on update*; that belongs to the
     explanation, not to what you have to do.
150. [x] (#271) **System status in the web interface** (plugin, instance admins only): `doctor`'s checks
     (database, migrations, Authentik, NPM, nodes with their commit, …) with *Check again*,
     without SSH to a node. Uses `GET /api/v1/health/details`.
151. [x] (#272) **Configs vault: compare two versions**, not only a version with the previous one: in *Versions*
     you choose *Compare with…* to see what changed between any two versions.
152. [x] (#273) **Audit log: every action a sentence.** A test finds all audit actions in the backend and requires a
     Dutch sentence in `auditText.ts`; the missing ones are added.
153. [x] (#274) **Docs: Vaultwarden's 2026 security advisories reviewed** against Vault-X (icons and
     SSRF, opening Sends concurrently, import into an organisation, anonymous hub, revoked members, sharing that
     fails halfway), with per advisory why Vault-X is (not) affected.
154. [x] (#275) **Docs: update the README** with what was added since round 12 (Configs vault, SSH vault, one-time
     links, expiry overview, nodes in `doctor`, export notifications).

## Round 14 (8/12, self-written after round 13: security, audit, Configs vault, ClusterForge)

135. [x] (#256) **API responses never cached**: `Cache-Control: no-store` and `X-Content-Type-Options:
     nosniff` on every backend response, like Vaultwarden; a route with its own
     `Cache-Control` (icons, note files) keeps it.
136. [x] (#257) **Emergency kit and notes in the audit log**: exporting (emergency kit, notes zip) and importing
     (notes) with only counts, like the Configs vault since #251.
137. [x] (#258) **ntfy notification on a full export** (whole Configs vault, all notes, emergency kit): a
     tripwire if someone else uses your session. Without name or content, with a link to the
     audit log; can be turned off in *Integrations*.
138. [x] (#259) **Readable audit log**: a column *What* in plain language with the details summarised
     ("exported 8 configs, whole vault"), next to the technical action.
139. [x] (#260) **Configs vault: *New file from this template…*** in a template's ⋯ menu, with the
     fill-in fields of #253 shown right away.
140. [x] (#261) **Configs vault: difference per file in the import window** for the files an import
     would update, before you click *Import*.
141. [x] (#262) **doctor: do all nodes run the same commit?** Every node reports itself in the database (name,
     commit, last seen); `doctor` and the dashboard show a node that lags behind after a
     ClusterForge update.
142. [x] (#263) **e2e notes: Ctrl+O with recently opened notes** (#250) in the browser, with an
     accessibility check of the quick switcher.
143. [x] (#264) **Docs ClusterForge**: the preflight only shows *On update* from the update after #248 (it runs
     the installed code); explanation and example in `docs/clusterforge.md`.
144. [x] (#265) **Configs vault: quick switcher (Ctrl+O)** with the recently opened files first, like in
     Notes.

## Round 13 (8/12, self-written after rounds 11 and 12: bug fixes, media, ClusterForge; new features as plugins)

123. [x] (#242) **CI: no longer cancel runs on main.** All CI runs on main of 8/12 were cancelled by the
     next merge (`cancel-in-progress`), so main did not get a single complete run. Only cancel PR runs;
     on main the running run continues and only the newest commit waits.
124. [x] (#244) **SSO plugins: see changes on the device.** The install script's `status` compares the
     placed files with the bundle's `SHA256SUMS`. Vault-X shows *changed on the device*
     (which files), the daily check reports it (ntfy problem and *Opgelost*), and the audit
     keeps it. Also `deploy/sso-plugin-install.sh status`.
125. [x] (#243) **Media: last `media-verify` in *Integrations*** (when, result, error). `media_sync.health`
     already knew it for `doctor`, the card did not show it yet.
126. [x] (#245) **Vault-X Sync and vaultx-notes: show that they are waiting** on a `429` (notice in Obsidian, line
     in the CLI), instead of silently waiting up to a minute.
127. [x] (#254) **Bitwarden: run the newest CLI locally against Vault-X right away** (do not wait for Monday's workflow):
     fix breakages, and if it passes, raise the tested version with `.github/scripts/bitwarden_tested.py`.
128. [x] (#249) **Notes: Dataview `LIST` and `TABLE` also read the draft** of the open note (fields,
     tags, inline fields), like `TASK` since #238.
129. [x] (#253) **Configs vault: templates with fill-in fields**: `{{name}}` and `{{name|default}}` in a
     template; *New from template* asks for the values and fills them in, in the browser.
130. [x] (#251) **Configs vault: exporting and importing in the audit** (number of files, no names or content),
     so you see when someone exported the whole vault.
131. [x] (#250) **Notes: Ctrl+O shows the recently opened notes first** (per device, like Obsidian's quick switcher),
     then the rest.
132. [x] (#246) **doctor: how many Bitwarden apps are older than the tested version** (INFO, with the device
     names), so you see which app needs an update.
133. [x] (#248) **ClusterForge: preflight shows what must happen *On update***: the CHANGELOG rows of the
     new commit that were not there yet, with their column *On update* (API and CLI), so step 2 of
     the runbook happens by itself.
134. [x] (#252) **CI: skip runs of already merged PRs.** On 8/12, 21 PR runs (14 jobs each) of already
     merged PRs were queued and main waited for hours. A first job checks whether the PR is still open; if not,
     all jobs skip (the run on main tests the same code). If that check fails, everything runs.

## Round 12 (7/12): seven features, each as a plugin, after the update to SSO management (`0af3ce0`)

Part of it already exists; per item it says what exists and what is missing. Only what is missing gets built,
as a plugin (on/off, nothing in the core when it is off).

115. [x] **Notes as an Obsidian vault on disk**: Markdown, `[[wikilinks]]`, tags and frontmatter in
     an ordinary folder the real Obsidian app opens directly, without an Obsidian plugin. Already there:
     Obsidian-style notes and Vault-X Sync (#148, needs the Obsidian plugin). Missing: a
     folder sync without plugin (CLI `vaultx-notes sync <folder>` that decrypts on the device; the server
     stays end-to-end encrypted) and a zip export of the vault with basic `.obsidian/` settings.
     *Done in #225: `vaultx-notes.mjs` (same engine as Vault-X Sync, renames by content,
     `--watch`, `.trash/`), zip export with `.obsidian/app.json`.*
116. [x] **Passkeys (FIDO2) in the vault and filled in by Vault-X Invuller**: the server already stores the Bitwarden apps'
     `fido2Credentials` encrypted. Missing: showing/managing in the web vault and
     WebAuthn sign-in via the Invuller (intercept navigator.credentials, sign with the key from
     the vault), first for sites that have a passkey in the vault. *Done in #226 (plugin `passkeys`):
     show and delete in the web vault, included when sharing and in the emergency kit, Invuller 0.8.0 signs in with
     a window (master password, counter, back to the browser). Creating stays with the Bitwarden apps.*
117. [x] **Password health**: weak, reused and exposed (HIBP k-anonymity) already exists as plugin
     `wachtwoordgezondheid` (#76). Check against its description; missing at most: overview per
     app from SSO management and a notification on a newly exposed password. *Done in #224: daily
     check after unlocking, the server only remembers ids of exposed items, ntfy on a new
     leak (+ Opgelost), badges per app in Check apps… and SSO > Overview.*
118. [x] **SSH vault**: SSH keys as items (Bitwarden type 5 exists in the web vault), linkable
     to a login from the ordinary vault, plus an SSH agent without keys on disk (agent on the
     device that keeps the keys from the unlocked vault only in memory; `SSH_AUTH_SOCK`).
     Missing: item-login link, the agent, docs. *Part 1 in #230: create and paste a key in the
     web vault, link to logins, docs/ssh-kluis.md. Part 2 in #231: vaultx-ssh-agent (keys only
     in memory, ssh_config per linked login, locks after 8 hours, stops when the plugin is off),
     tested with the real ssh-add, ssh-keygen -Y sign, ssh -G and an SSH login on OpenSSH 10.6.*
119. [x] **Sharing with an expiry date via a one-time link**: Send (#100/#113) has an expiry date and a maximum
     number of opens. Missing: "one-time" as one click (max 1, then gone), sharing a vault item directly
     as a Send, and an overview of open links. *Done in #223: the content is wiped from the server after opening,
     the public page asks for a click first, and ntfy reports the opening.*
120. [x] **Emergency access after waiting X days**: exists as plugin `noodtoegang` (#102/#114, waiting time in
     days, view or take over). Check against its description; missing at most: reminders
     during the waiting time via the notification centre (item 121). *Done in #222: 1 day in advance and when the
     access is open, via the expiry overview and ntfy.*
121. [x] **Expiry overview + notification centre**: certificates (NPM, #62), API keys (#70), tokens
     (Authentik API token, media token, Vault-X Sync devices) and expiry dates in vault items (field
     `vx:verloopt`) on one page, with a notification centre in Vault-X (list + ntfy) that warns
     30/7/1 days in advance. *Done in #221 (plugin `verloopoverzicht`): also certificates in Authentik and
     cards; the notification centre is the central ntfy (#219), not a separate list in Vault-X. Vault-X does not know the media
     and ntfy tokens, Vault-X Sync devices do not expire.*

122. [x] **Files/Configs vault** (7/12): a separate, end-to-end encrypted vault with
     folders and subfolders for configs, txt files, scripts and templates (now scattered everywhere), with
     version history, search and syntax highlighting. As a plugin; reuses what it can from Notes
     (encryption, versions, highlight.js) but with its own tree and without Markdown rendering.
     *Done in #233 (plugin `configs-kluis`, migration 0054): menu Configs vault with tree, search in
     names and content, editor with colours and line numbers, a version per save (50) with compare
     and restore, conflicts between devices, templates, folder/zip import (importing again
     updates) and zip export (scripts executable). Paths and names only encrypted, not in
     the URL either.*

## Round 11 (7/12 evening, same focus: bug fixes, media, ClusterForge; new features as plugins)

105. [x] (#236) **Media: snapshot list shows what was cleaned up**: Integrations card *Snapshots on media* with
     "kept: last/week/month" per snapshot and the number cleaned up at the last push.
106. [x] (#237; the content was already searched, now with the line and highlighting) **Media: the viewer also searches note content** (before: titles only) and shows attachments inline (images).
107. [x] (#202) **doctor: `media-verify` older than 2 days = attention**, so a stalled timer stands out.
108. [x] (#203, as field `commit` in /health/ready) **ClusterForge: `GET /api/v1/health/version`** without a key (only version and schema), so
     ClusterForge can check per node after an update whether the right commit runs.
109. [x] (#235) **SSO plugins: sign the bundle**: SHA-256 of the bundle also in the registry's `plugin.json`
     and in the audit on every rollout, so you later see which bundle is on a device.
110. [x] (#204) **Vault-X Sync: the dialog shows the limit** (requests per minute), and `doctor --only plugins` reports
     devices that were throttled in the last 24 hours.
111. [x] **Notes: tick off Dataview `TASK` in the view** (like ```tasks), with the right line in the right note. *Done in #238: tick with note, line and fingerprint of the line; `TASK` reads the draft of the open note.*
112. [x] **Bitwarden-latest workflow: let `BITWARDEN_TESTED` move along**: if the newest CLI passes,
     the workflow opens a PR that raises the pinned version in ci.yml and `vault_auth.py` together.
     *Done in #240: pinned version in `.github/bitwarden-cli-version` (GITHUB_TOKEN may not push workflows), job `bump`.*
113. [x] **E2E: Vault-X Sync 429** in the Obsidian e2e (set the limit low, the sync must still complete). *Done in #239: a second Vault-X with limit 10, `obsidian-plugin/e2e/limiet.ts`.*
114. [x] (#234) **Docs: update runbook with the preflight API** in `docs/clusterforge.md` as a fixed step before every update,
     with what to do on `pip_install: true` and `downgrade: true`.

## Round 10 (7/12, same focus: bug fixes, media, ClusterForge; new features as plugins)

94. [x] (#193, upload; no URL to avoid SSRF) **ClusterForge: preflight via the API**: `GET /api/v1/health/preflight?bundle=<url>` or an
    upload of the tarball, so ClusterForge does not need to SSH into the node; same contract as #182.
95. [x] (#200; Vault-X deletes with DELETE, brief updated) **Media: clean up snapshots on media**: Vault-X asks media to keep only the last N (configurable)
    and one per week/month (protocol extended, brief for the media project).
96. [x] (#198; without KaTeX/highlight.js) **Media: the viewer also shows Dataview and callouts**: the read-only viewer renders notes with
    the same markdown as the web interface (callouts, tasks, footnotes).
97. [ ] **SSO plugins: a second plugin**: an SSO button for another app without its own OIDC from the
    homelab list (review open items Rustdesk/Wger), or a TrueNAS helper script; with the same installer conventions.
98. [x] (#197) **SSO plugins: test rollout from ClusterForge**: e2e that unpacks the bundle (#164) and
    runs `vaultx-install.sh` as ClusterForge would, without Vault-X SSH.
99. [x] (#196; threshold = pinned CLI version in ci.yml) **Bitwarden apps: report an old client**: *My vault* > devices marks a Bitwarden client
    that is older than the last tested version (from the weekly `bitwarden-latest` workflow).
100. [x] (#191) **doctor: `--only <check>`**: run one check (e.g. `media-sync`) for timers and ClusterForge.
101. [x] (#192) **Notes: Dataview `TASK` queries**: `TASK FROM #tag WHERE !completed` as a task list (read only).
102. [x] (#194) **Security: rate limit on `/api/v1/me/notes` with vault tokens**: per device, so a
    misconfigured Vault-X Sync does not flood the server; notice in the Obsidian dialog.
103. [x] (#199) **E2E: preflight and media-verify in CI**: CLI tests against a real checkout of the previous
    release commit (git worktree) in the CI job.
104. [x] (#195) **Docs: plugin overview with background tasks and env variables** per plugin, generated from
    `app/plugins.py` and tested so it does not go stale.

## Round 9 (7/12, same focus: bug fixes, media, ClusterForge; new features as plugins)

82. [x] (#179) **Media: show the snapshot header before restoring**: date, instance, schema and counts
    (users, items, notes) from the unencrypted header, so you pick the right snapshot;
    warning if the schema does not fit, before you type TERUGZETTEN (restore).
83. [x] (#180) **Media: `media-verify`**: CLI + systemd timer (like `verify-backup`) that fetches the newest snapshot
    from media, opens it with the passphrase and compares schema and counts with the live database;
    result in `doctor` and the metrics. That way you know the emergency copy really works.
84. [x] (#181) **Runbook: fully restore Vault-X from media**: new cluster with ClusterForge on the
    commit from the header, restore, the vault's 2FA (different `VAULTX_SECRET_KEY`), sign in the Bitwarden apps and
    Vault-X Sync again. In `docs/`, linked from the Integrations card.
85. [x] (#182, CLI; version per node is already in /health/ready) **ClusterForge: preflight before an update**: `python -m app.cli preflight --to <commit>` or
    `GET /api/v1/health/preflight` says which migrations come, whether there are new pip dependencies
    (like `asyncssh[bcrypt]`) and whether the nodes run the same version; contract in `docs/contract/`.
86. [x] (#183; the Invuller does not sign in via /identity and has its own versioning, "old" notice only for Vault-X Sync in #174) **Version of all clients per device**: besides Vault-X Sync also the Bitwarden apps
    (`Bitwarden-Client-Version`) and the Invuller in `vault_devices.client_version`; *My vault* >
    devices shows it, with a notice for an old client.
87. [x] (#184) **Sign out Vault-X Sync devices from the Obsidian dialog**: button *Sign out* per device
    (same as for the vault devices), with audit.
88. [x] (#185) **SSO plugins: daily check as a plugin background task**: every day *Check* on all
    targets (ordinary login present, SSO button works, version outdated); ntfy on a change,
    dashboard warning; skips if the plugin is off.
89. [x] (#186) **E2E for SSO plugins in the web interface**: asyncssh server in the e2e script, create a target,
    confirm the host key, roll out with a private key, see log and status.
90. [x] (#187; item, Send and emergency access windows already had axe, no new errors) **A11y: axe in the vault e2e tests too**: item window, Send window, emergency access and shared vaults;
    fix the errors found.
91. [x] (#188; only 2 *minor* found, no *moderate*: empty table headers, now a hidden header "Actions" everywhere) **A11y: less severe axe findings**: `E2E_AXE_REPORT=1` on the smoke test, clean up the *moderate*
    findings (landmarks, heading levels).
92. [x] (#189) **Media: watch the size**: snapshot size in the metrics and the Integrations card, warning
    above a threshold (attachments grow), test with 5000 items for memory and time.
93. [x] (7/12: no open dependabot PRs) **Dependabot updates** that are green get merged, one per PR, with the fixed test round.

## Round 8 (6/12 evening, focus this week: bug fixes, media, ClusterForge; new features as plugins)

69. [x] (#164) **SSO plugin bundle for ClusterForge**: `GET /api/v1/sso-plugins/<key>/bundle` (an admin's API
    key) returns the same tar with `plugin.json`, installer and files, with the SHA-256 in a header,
    so ClusterForge can do the same rollout later (choice of 6/12: Vault-X registry + SSH, ClusterForge may follow).
70. [x] (#173) **SSO plugins: SSH key per rollout**: besides the password paste a private key (with
    passphrase), like the password only in memory for that one rollout, never stored.
71. [x] (#169, notice only: remove via the existing NPM buttons) **SSO migration: recognise a double login**: an app with its own SAML/OIDC in Authentik and still
    forward auth in NPM (Zabbix, an open item from the homelab SSO documentation) as a warning with
    "remove forward auth" (dry run, journal).
72. [x] (#166) **Media sync in the Integrations card**: age of the last snapshot with a badge
    (on time / behind / failed) from the new `health`, and the last error in full.
73. [x] (#175, also found a bug: the confirmation after restoring disappeared immediately) **E2E for restoring from media**: fake media in the e2e script, restore via the
    web interface into an empty Vault-X, then sign in to the vault.
74. [x] (#167) **Plugins page links to settings**: for a plugin with a group on *Integrations*
    (media, HIBP, Authentik) a link "Configure", and for a plugin with a page a link "Open".
75. [x] (#168) **Dataview: inline fields**: `key:: value` in the text counts as a field (like Dataview),
    also in `WHERE`, `SORT` and `TABLE`.
76. [x] (#174) **Vault-X Sync: show the version in Vault-X**: the Obsidian plugin sends its version along; *Notes* >
    *Obsidian* shows per device which version it has and whether a newer one exists.
77. [x] (#165) **Update the contract of `doctor --json`**: the checks `plugins` and `media-sync` in
    `docs/contract/` and in the contract test, so ClusterForge can rely on them.
78. [x] (#176; restore block already in #175) **A11y round on the new screens**: axe on *SSO plugins*, the restore block and Dataview tables
    in the e2e, fix errors.
79. [x] (#170 for #150) **Dependabot updates** that are green get merged (#150 etc.), one per PR, with the fixed test round.
81. [x] (#177) **Links e2e: CSP message from DOMPurify in a newer Chromium**: investigated: not
    DOMPurify but Chromium itself (158) reports "Executing inline event handler … blocked" already when parsing
    an `on*` attribute in an inert document (`DOMParser`, `<template>`, `createHTMLDocument`),
    also without DOMPurify. Nothing runs. The e2e now ignores that one message only during the readable
    version and clicks the sanitised element to prove nothing executes.
80. [x] (#172) **Rustdesk and Wger on the SSO migration page**: recognise them in the catalogue with the recommended
    method (open items from the homelab SSO documentation), with the settings the app needs.

## Round 7 (6/12, planning: plugins, Obsidian, media, then this list)

56. [x] (#147) **Plugins**: core always on, 14 plugins on/off under *Settings > Plugins*.
57. [x] (#148) **Obsidian**: plugin Vault-X Sync, notes synced end-to-end with an Obsidian vault.
58. [x] (#149) **Sync with media**: encrypted read-only snapshot to the media project, viewer, restore.
59. [x] (#151) **Download Vault-X Sync from Vault-X itself**: the plugin is built along with the web interface;
    *Notes* > *Obsidian* gives `main.js` + `manifest.json` (zip) and the steps, no CI artifact needed any more.
60. [x] (#156) **Watch media sync**: last push on the dashboard, ntfy notification after a failed push,
    `doctor` and `/api/v1/metrics` show the age of the last snapshot.
61. [x] (#157) **Restore from media in the web interface**: in an empty, new Vault-X (admin) choose a
    snapshot, passphrase, confirm; before, that was only possible via API or CLI.
62. [x] (#162, own plugin) **Dataview-lite in Notes**: a ```` ```dataview ```` block with `LIST`/`TABLE ... FROM #tag
    WHERE ... SORT` is shown in the web interface (read only), so notes from Obsidian also look
    usable in Vault-X.
63. [x] (#152 block references, #161 inline footnotes, line breaks, [/] and [-], embedding without properties) **Review Obsidian syntax in the web interface**: callouts, `![[embeds]]`, block references
    `^id`, `==highlight==`, `%%comment%%`, frontmatter properties; add what is missing, with tests.
64. [x] (#73) **Obsidian Tasks syntax**: tasks with `📅`, `⏳`, `🔁`, priorities and `✅ date` in Vault-X's task list
    (#73) read and written like the Tasks plugin, so both sides show the same tasks.
65. [x] (#160, as secure notes instead of a zip: readable in every Bitwarden app that way) **Emergency kit with notes**: the encrypted emergency kit (#77) optionally includes the notes
    (Markdown in a zip, with the same passphrase).
66. [x] (#158) **Plugins in config backup and doctor**: the nightly configuration export (#57) stores which
    plugins are off; `doctor` reports disabled plugins and plugins waiting for another.
67. [x] (#159) **Faster CI**: split the big notes-e2e job into parallel jobs (vault, notes, admin,
    Obsidian/media), so a PR turns green faster and an error is visible sooner.
68. [x] (#163) **Update the documentation**: README and `docs/README.md` with plugins, Obsidian and media sync,
    plus a screenshot of *Settings > Plugins*.

## Round 6 (1/12, with priority)

52. [x] (#127) **Standalone integrations**: Authentik API token (and URL), ntfy and HIBP configurable in
    Vault-X itself (Integrations), encrypted in the database, env variable as fallback.
53. [x] (#128) **Link an Authentik account instead of an empty account**: akadmin created a
    new, empty account. Now a choice screen (link or deliberately new), linking from your
    account page (cleans up the empty account) and `delete-empty-user`.
54. [x] (#129) **Local login from outside too**: required second step, limit per IP on top of
    the lockout per account, ntfy notification on every external local login, link "Sign in
    without Authentik" under the Authentik button, adjusted text on the login page.
55. [x] (#130) **NPM in Integrations and timeouts**: show, test and add NPM connections in
    Integrations, recommend a separate NPM account without 2FA (no 2FA code in Vault-X, by
    request); every test button gives up after 10 s with a clear error.

## Round 5 (1/12, before the rest)

50. [x] (#125) **Are all your apps in the vault?** ClusterForge passes its self-hosted apps to Vault-X;
    the web vault shows which do not have an item yet, creates one (user, password, TOTP)
    and lets you tag apps without a login as "no login".
51. [x] (#126) **Fill automatically on a matching address, also Enter** (SSO-like): the Invuller also fills
    in when several items match (last chosen item per site), with switches in the extension.

## Round 4 (1/12, after file Sends and emergency access takeover)

Order: first what helps right away without risk (cleaning up, load time, checks), then ease of use,
then the big Bitwarden features.

38. [x] (#115) **Empty the trash automatically**: items that have been in the trash longer than `VAULTX_VAULT_TRASH_DAYS`
    are permanently gone, with attachments and audit. Off by default (Bitwarden: 30 days),
    because after the incident of 23/11 you do not want to lose anything silently.
39. [x] (#116) **Faster web interface loading**: heavy libraries (diagrams, Argon2) only load when a
    page needs them; the bundle size warning at `npm run build` is gone.
40. [x] (#117) **Accessibility**: axe-core in the smoke test of all pages; fix serious errors (labels,
    contrast, buttons without a name).
41. [x] (#118) **Index on every foreign key**: a test that finds missing indexes and a migration for what
    is missing (deleting users and organisations stays fast that way).
42. [x] (#119) **Report CSP violations**: the browser reports them to Vault-X (`report-to`), they go
    into the audit in limited form; that way a broken or attacked page stands out.
43. [x] (#120) **Pin the contract for ClusterForge**: JSON schemas of `doctor --json`,
    `verify-backup --json` and `/api/v1/health/details` in the repo, with a test, so a
    ClusterForge task does not break silently.
44. [x] (#121) **Security notices in the vault**: new device signed in, series of failed attempts,
    emergency access requested or taken over: at the top of *My vault*, without e-mail.
45. [x] (#122) **Bulk actions in the web vault**: several items at once to a folder, the trash or a
    shared vault.
46. [x] (#123) **Getting started**: checklist for a new user (activate vault, connect extension,
    two-step verification, emergency access) and `docs/aan-de-slag.md`.
47. [x] (#124) **Review the docs**: outdated "not yet" sentences and phase references removed, an index
    `docs/README.md`.
48. [x] **Key rotation of the user key** (done in 202-204, #329-#331): new user key, everything re-encrypted in the browser
    (items, folders, Sends, emergency access, memberships), like Bitwarden's "Rotate encryption key".
49. [x] **Sign in to the Bitwarden apps via Authentik** ("Enterprise single sign-on"); the master
    password is still needed to unlock. Done in 177-179 (#300, #302, #303).

## Round 3 (1/12, after Send and emergency access)

Order: small and immediately useful first (performance, security, updates via ClusterForge), then
ease of use and the bigger features.

26. [x] (#103) **Gzip on sync and item lists**: a full vault is quickly megabytes of JSON; only on the
    Bitwarden paths that need it, not on attachments or pages with input from outside.
27. [x] (#104) **Limit attempts per IP address** on `/identity/connect/token` (password, API key,
    Send): besides the lockout per account also a limit per IP, with `Retry-After`.
28. [x] (#105) **Safe during a ClusterForge rolling update**: a node with older code than the
    database schema refuses writes (503 with `Retry-After`) instead of half working.
29. [x] (#106) **Sends in the web vault**: list, new text Send, copy link, revoke, without a
    Bitwarden app.
30. [x] (#107) **Vault overview for admins**: per user vault active, two-step verification,
    last sync, number of devices (no content), like Vaultwarden's admin page.
31. [x] (#108) **Verify backups**: `python -m app.cli verify-backup <dump>` restores the nightly dump
    into a temporary database and runs `doctor` on it; suitable for a ClusterForge task.
32. [x] (#109) **Export the audit** (CSV) and set a retention period.
33. [x] (#110) **Faster web vault operation**: shortcuts (`/` search, `n` new, Esc) and copy buttons
    for username and password in the list.
34. [x] (#111) **Test the newest Bitwarden CLI weekly**: scheduled CI job with `@bitwarden/cli@latest`
    next to the pinned version, so a breakage stands out before the apps update.
35. [x] (#112) **Guide for Vault-X with ClusterForge**: updating, rolling back, restoring and
    verifying a backup, in one document.
36. [x] (#113) **Files via Send** (same storage and limits as attachments).
37. [x] (#114) **Emergency access takeover**: after approval the trusted person can set a new master
    password (like Bitwarden's "Takeover").

## Round 2 (30/11, after shared vaults)

Order: small and immediately usable first, then the bigger Bitwarden features.

15. [x] (#92) **Passphrase generator**: besides the password also a passphrase (EFF word list, separator,
    capitals, digit), like Bitwarden. Everything in the browser.
16. [x] (#93) **Confirm members in one click**: admins see "N members waiting" when unlocking and
    confirm them all at once (the key is still only encrypted in the browser).
17. [x] (#94) **Attachments on shared items**: uploading, downloading and sharing items with attachments
    (key per attachment with the organisation key).
18. [x] (#95) **Audit of shared vaults**: who created, changed, shared or deleted which shared item,
    and who confirmed which member (without content), visible in the organisation's audit log.
19. [x] (#96) **Smoke test of all pages** in Chromium: every page loads without errors in the console
    (catches errors in lazy loading and in the Content-Security-Policy).
20. [x] (#97) **Faster sync with shared vaults**: access and collections with a handful of queries instead
    of per organisation; test with 2000 items and 50 collections. Measured: the sync already did a fixed
    number of queries (2000 items in ~0.1 s); a member now only fetches the items of their collections
    (filter in SQL), and the test guards the number of queries.
21. [x] (#98) **Metrics for monitoring** (`/metrics`, Prometheus format): requests, sync duration, sessions,
    state of the LDAP outpost and NPM sync. Only with a token or from trusted addresses, so
    ClusterForge or Uptime Kuma can watch along.
22. [x] (#99) **`bw login --apikey`**: personal API key for the Bitwarden CLI (client_credentials),
    for scripts on servers without a master password in the shell history.
23. [x] (#100) **Send**: share text temporarily via a link, with expiry date, maximum number of opens and
    optional password; also works from the Bitwarden apps. Files later.
    Public page `/send`; migration 0033.
24. [x] (#102) **Emergency access**: a trusted person can view your vault after a waiting period (takeover later),
    as with Bitwarden.
25. [x] (#101) **Change list per version** (`CHANGELOG.md`): per PR what is new, which migration and
    what to test, so an update via ClusterForge stays predictable.

## Round 1 (30/11)

### Ideas from the maintainer (first)

Order of work: 2, 4 and 3 first (small, immediately usable). Item 1 touches the whole Bitwarden API (organisations,
collections, keys per member) and becomes its own series of PRs after the small items 5 to 14.

1. [x] **Shared vaults** (#89, #90, #91) with permissions per person or group (later also for customers).
   Bitwarden organisations and collections, so the Bitwarden apps and the extension show them.
   Vault-X teams (and therefore Authentik groups) get access per collection: read,
   edit or manage. Keys stay end-to-end: the organisation key is created in the browser
   and encrypted per member.
   Series (choice of 30/11: Bitwarden organisations, recommended):
   - [x] 1a (#89) data model (migration 0029), turning on, confirming members, collections with access
     per team or person, sync and `/api/collections` for the Bitwarden clients.
   - [x] 1b (#90) creating, sharing, editing and deleting items in an organisation from the apps
     (`/ciphers/create`, `/ciphers/{id}/share`, `collections_v2`), with the permissions per collection.
   - [x] 1c (#91) web vault: turn on a shared vault, confirm members, manage collections and access,
     show, create and share the organisation's items (e2e in Chromium).
   - [x] 1d (#90) e2e with the real Bitwarden CLI (`bw list items --organizationid`, `bw move`).
2. [x] **Password health** (#76): weak, reused and exposed passwords. Everything in the browser
   after unlocking; exposed via Have I Been Pwned with k-anonymity (only the first 5 characters
   of the SHA-1 leave the browser). No strength rules when saving.
3. [x] **Rotating passwords** (#78) for your own apps via their API: NPM (users), Proxmox
   (`pveum`/API users, only realm `pve`), OPNsense (local users). Create a new password
   in the browser, store it in the vault first (the previous version stays), then set it in the app,
   then test; on an error, roll back.
4. [x] **Emergency kit** (#77): encrypted export on paper or USB. A PDF/HTML page with the
   recovery data and an encrypted export file (Bitwarden format, with its own
   password), plus an explanation of how to restore without Vault-X.

### Remaining improvement list (reviews 2 and 3)

5. [x] **`/health/ready` knows the migration state** (#79): 503 as long as the database is not at the
   expected Alembic revision. That way ClusterForge can wait per node until the update is done.
6. [x] **Atomic lockout counters** (#80) in SQL (`failed_logins = failed_logins + 1`) for
   password login, changing the password and the Bitwarden login.
7. [x] **Automatic login "everyone"** (#81) only for instance admins, and redirect URIs
   only to domains of your own NPM hosts (unless an instance admin allows it).
8. [x] **Vault only on a verified e-mail address** (#82) from Authentik (or an account an
   admin created), so nobody can take over someone else's address.
9. [x] **Frontend tests and lint in CI** (#83; oxlint instead of ESLint, because typescript-eslint does not support TypeScript 7 yet): vitest for `markdown.ts` (XSS examples),
   `crypto.ts` (test vectors) and `tasks.ts`; ESLint with `react-hooks`.
10. [x] **`X-Forwarded-Proto` and `X-Forwarded-For`** (#84) only from the trusted proxy
    (`VAULTX_TRUSTED_PROXIES`), also in the Docker nginx.
11. [x] (#85) **Load time**: lazy load admin pages, My vault and Notes.

### New

12. [x] (#86) **ClusterForge integration**: `python -m app.cli doctor --json` and a
    `GET /api/v1/health/details` with the same checks, so ClusterForge can decide per
    node after an update whether it may continue (without reading SSH output).
13. [x] (#87) **Runbook "LDAP login no longer works"**: restore the MFA flow without Vault-X (in Authentik
    itself), break-glass per app, and reading the outpost logs.
14. [x] (#88) **Sign out everywhere via Authentik**: back-channel logout with a required `exp` and
    `jti` against reuse, and a button "sign out everywhere" that also signs out the Bitwarden
    devices. Built: `jti` required and single-use; `exp` checked when present, otherwise
    at most 5 minutes old, so a token without `exp` keeps working.
