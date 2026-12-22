# Bitwarden security advisories of 2025 and 2026, checked against Vault-X

Vault-X speaks the Bitwarden API, and the Bitwarden apps (extension, desktop, phone, CLI) are
clients of Vault-X. What went wrong at Bitwarden itself is therefore a good checklist, just like the
[Vaultwarden advisories](vaultwarden-meldingen-2026.md). Below is every Bitwarden security advisory
for the server, the clients and the CLI up to and including **8 December 2026**, with why Vault-X is
(not) affected. There is one from 2025, and it is disputed; the rest are from 2026. Two research
papers that also hit Bitwarden are covered too: clickjacking of extensions (August 2025) and a
malicious server (ETH Zürich, February 2026).

Checked on **8 December 2026** against `main` after #303 (backlog 180). Sources: the
[Bitwarden server releases](https://github.com/bitwarden/server/releases), the CVE records (search
for the CVE number at [cve.org](https://www.cve.org/) or the NVD), the
[Bitwarden statement on the CLI on npm](https://community.bitwarden.com/t/bitwarden-statement-on-checkmarx-supply-chain-incident/96127),
[CERT VU#516608](https://kb.cert.org/vuls/id/516608) and the ETH Zürich paper
([eprint 2026/058](https://eprint.iacr.org/2026/058)).

The tests are in `backend/tests/test_bitwarden_advisories.py`, `extension/test/passkey.test.js`
and `e2e/invuller_e2e.py` (step *Clickjacking*).

## In short

- **No server advisory affects Vault-X.** Each advisory says why, with a test that tries the same
  attack against Vault-X.
- **Many advisories are about parts Vault-X does not have:** SCIM, providers (MSP), billing, *log in
  with another device* (auth requests, Trusted Device Encryption), app events (`/collect`), import
  into an organization, integrations with webhooks or a SIEM, Key Connector and account recovery by
  an admin.
- **Two improvements are now in Vault-X (#304):**
  - CI installs the Bitwarden CLI without install scripts, the weekly test only a version that has
    been on npm for 3 days, and a known compromised version can never become the tested version
    (CVE-2026-42994).
  - **Invuller 0.9.2** ignores a click on the picker or on *Save in Vault-X?* when the page hides
    or covers it (clickjacking).
- **The fingerprint phrase is in too (#311, backlog 187):** before an admin confirms a member of a
  shared vault and before you grant emergency access, the web vault shows that person's five words,
  the same as in their Bitwarden app. See
  [A malicious server](#a-malicious-server-eth-zürich-february-2026).

## Server

| Advisory | About | Vault-X |
|---|---|---|
| CVE-2026-43638, fixed in 2026.4.1 | `POST /ciphers/import-organization` skipped the check when the collection list was empty: anyone could write items into another organization | **Not applicable:** that endpoint does not exist (test). `/ciphers/import` only accepts personal items, an item with `organizationId` is refused. A new organization item needs at least one collection where you may edit (`_check_target`). |
| CVE-2026-43639, fixed in 2026.4.0 | A provider's service account added an arbitrary organization to its provider (`/providers/clients`) | **Not applicable:** no providers (only in Bitwarden's cloud). |
| CVE-2026-43640, fixed in 2026.4.1 | Viewing or rotating an organization's SCIM key without master password | **Not applicable:** no SCIM. The personal API key (`bw login --apikey`) requires the master password to view and rotate (in the web vault also the vault's second step when it is on), in the web vault and via the apps (`/api/accounts/api-key`, `/rotate-api-key`). A wrong password rotates nothing (test) and counts towards the lockout. |
| CVE-2026-57520, fixed in 2026.5.0 | A custom role with *ManageUsers* removed admins via the bulk endpoint, which did not check the hierarchy | **Not vulnerable:** no bulk endpoint. Every change goes one member at a time through the same check (`_member_for_change` in `app/services/tenancy.py`): an admin cannot remove or demote an owner nor make anyone owner, a team admin only manages their team, the last owner cannot leave, and a membership from an Authentik group can only be changed in Authentik (test). |
| CVE-2026-57521, fixed in 2026.5.0 | Fetching billing data of any organization | **Not applicable:** no billing. An organization you are not a member of does not exist for you (404, `test_tenancy.py`). |
| CVE-2026-57522 (low), fixed in 2026.5.0 | A name with JSON characters went unencoded into the messages to webhooks, Slack or a SIEM (`ReplaceTokens`) | **Not vulnerable:** no event integrations. The notifications Vault-X does send (ntfy, the push relay) are built as a JSON object with the standard encoder, never as a text template; a name stays text (test). The push relay never gets names. |
| CVE-2026-60104 (critical), fixed in 2026.6.0 | `POST /auth-requests/admin-request` did not check whether the e-mail address belonged to the requester: a member got another member's vault key and a token (Trusted Device Encryption) | **Not applicable:** no Trusted Device Encryption, so no `admin-request`: the endpoint returns 404 (test), also with the plugin *Log in with device* (backlog 194). That only knows requests from a known device of the vault itself, approved by another device of the same vault. |
| CVE-2026-71959, fixed in 2026.7.2 | `POST /collect` wrote forged events into the audit log of any organization | **Not applicable:** Vault-X accepts no events from the apps (`/events/collect` returns 404, test). Only the server itself writes the audit log, for what it did itself. |
| CVE-2026-101878, fixed in 2026.5.0 (since 2025.6.0) | With SSO the identity provider id was truncated to 50 characters: whoever signed in with the same prefix ended up in another account | **Not vulnerable:** an Authentik account is looked up on issuer and the whole subject; PostgreSQL truncates nothing in a comparison. The Bitwarden apps via Authentik (#300) also only sign in to a linked account, never by e-mail address (test with a subject that starts like someone else's, with the same e-mail address). |
| CVE-2026-119414, fixed in 2026.10.1 | With the Entity Framework database an item could enter a read-only collection via `POST /ciphers/create` | **Not vulnerable:** permissions are computed on every request from membership, confirmed key and access per collection. A new item is only created if you may edit in every chosen collection of that organization; collections without an organization are refused (test). |

## Clients and CLI

| Advisory | About | Vault-X |
|---|---|---|
| CVE-2026-42994, CLI 2026.4.0 on npm | A compromised `@bitwarden/cli` 2026.4.0 was on npm on the evening of 22 April 2026 (according to Bitwarden from 21:57 to 23:30 UTC). A preinstall script stole developer and CI secrets (GitHub, npm, cloud, SSH). Fixed in 2026.4.1. | **Did not hit Vault-X** (Vault-X's CI did not exist yet), **but could have:** CI installs the CLI from npm for the e2e tests, and the weekly test [Latest Bitwarden CLI](bitwarden.md) the newest version. Since #304: every install in CI with `--ignore-scripts` (the CLI needs no install script), the weekly test only a version that has been on npm for 3 days (`--before`, also for dependencies), and `.github/scripts/bitwarden_tested.py` refuses a known compromised version (list `BAD`) as tested version or to run. The job that installs may only read; the job that opens the PR installs nothing. The server, the web vault and the Invuller do not use the CLI. |
| CVE-2026-144661, extension 2026.2.0 | `isValidRpId` checked a subdomain without a dot boundary: a neighbouring host could request passkeys of another host | **Not vulnerable** (Invuller since 0.8.0): the rpId must be the host itself or a domain above it, with a dot as boundary, no IP address and no public suffix. A passkey only matches exactly its rpId (tests with a neighbouring host and a suffix without a dot). |
| CVE-2025-5138 (disputed), May 2025 | XSS via an uploaded PDF file, in the web vault up to 2.25.1. Bitwarden: such files are downloaded, not shown in the browser. | **Not vulnerable:** attachments and Send files are end-to-end encrypted, the server never returns them as a page. The web vault decrypts them in the browser and saves them as a download. An archived web page in *Links* comes with `Content-Security-Policy: sandbox` (no scripts, its own origin). |
| Clickjacking of extensions ([CERT VU#516608](https://kb.cert.org/vuls/id/516608), DEF CON 33, August 2025) | A page makes an extension's elements invisible, or lays something over them that lets the click through, and so lures a click that fills in data | **Partly, fixed in Invuller 0.9.2:** the picker (only when several logins match the site) and the *Save in Vault-X?* prompt ignore a mouse click when the page made them (or `<html>`) transparent, hidden, filtered or clipped, when the browser sees them covered (IntersectionObserver v2, Chromium and Edge), or in the first half second. The menu then says to choose with ↓ and Enter; the keyboard keeps working. The Invuller only fills cards and identities from the popup window, never from the page (e2e step *Clickjacking*). **Invuller 0.9.14:** menu, icon and prompt are in the browser's top layer (popover) with an `!important` style from the closed shadow root, so the page can no longer hide them with CSS or cover them with a normal element; in Firefox (no IntersectionObserver v2) every open popover, modal dialog, fullscreen or view transition of the page counts as covering. |

### Automatic filling stays a choice

By default the Invuller fills in by itself when an item's address matches exactly (that is how
signing in via Authentik works in one go). A script on a site that matches an item can thus get
that one item's data, with or without a click. That applies to every password manager that fills in
by itself; Bitwarden therefore turns it off by default. If you prefer not to have it, turn off
*Fill in automatically when the address matches* in the Invuller settings (or `vx:invullen` = `nee`
per item, see [invuller.md](invuller.md)).

## A malicious server (ETH Zürich, February 2026)

The paper *Zero Knowledge (About) Encryption* (Scarlata, Torrisi, Backendal and Paterson, USENIX
Security 2026) describes 12 attacks on Bitwarden by someone who controls the server. With Vault-X
that is your own server; so it is about what still protects the clients when that server is
compromised. Bitwarden is adapting the apps; for Vault-X's own clients (web vault and Invuller) it
is like this:

| Attack | Vault-X |
|---|---|
| Imposing fewer KDF iterations (BW07) | The web vault and the Invuller refuse PBKDF2 below 600,000 iterations and Argon2id below 2 iterations, 16 MiB or 1 thread. The Bitwarden apps accept from 5,000. |
| Back to encryption without MAC (BW11, BW12) | The web vault and the Invuller only accept EncString type 2 (AES-CBC with HMAC-SHA256) and verify the MAC before decrypting. |
| Making clients use a public key of the server's choice (BW01, BW08, BW09) | No automatic enrollment, no account recovery and no Key Connector (BW02, BW03). Confirming a member of a shared vault and emergency access do exist: the web vault then encrypts for the public key the server gives. That is why it first shows that person's fingerprint phrase, derived from exactly that key and the same as in their Bitwarden app (test vector of the Bitwarden SDK); your own phrase comes from your own private key (#311, backlog 187). In Bitwarden you can turn that question off, in Vault-X you cannot. |
| Swapping or changing fields or metadata of items (BW04, BW05, BW06, BW10) | Inherent to the Bitwarden format, which Vault-X follows to stay compatible. The same as with Bitwarden. |

## Checking again

On a new Bitwarden advisory (server, clients or CLI) this document comes back into the backlog,
just like [the Vaultwarden one](vaultwarden-meldingen-2026.md).
