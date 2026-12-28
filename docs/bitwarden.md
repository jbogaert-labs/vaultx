# Vault for Bitwarden® clients

Vault-X has a personal password vault that works with the official
Bitwarden apps, browser extensions and CLI. Vault-X is not affiliated with
Bitwarden, Inc.; it only speaks the same protocol.

What works: signing in, syncing, items and folders, importing, attachments,
website icons, two-step verification with an authenticator app and changing the
master password (or the key derivation). Organisations, sharing, Sends, live sync
and emergency access come later (see the bottom).

## How it works

1. You sign in to Vault-X via Authentik and open **My vault**.
2. There you choose a master password. Your **browser** derives the keys from it
   (PBKDF2-SHA256, 600,000 iterations, salt = your e-mail address) and only sends
   encrypted keys and a derived hash to Vault-X. The master password itself never
   leaves your browser.
3. In a Bitwarden app you choose *Self-hosted*, enter the Vault-X URL and sign in
   with your e-mail address and master password, or via Authentik (see
   [Signing in via Authentik](#signing-in-via-authentik-plugin-bitwarden-sso)).

A vault always belongs to a Vault-X user, and therefore to an Authentik
identity. Creating a vault from the Bitwarden apps ("Create account") is not
possible; the server then points to Vault-X.

The vault is tied to your e-mail address. That is why Authentik must report that
address as verified (`email_verified` in the ID token), or your account must have
been created by an admin (`create-user`), or you are an instance admin.
Otherwise anyone allowed to change their own address in Authentik could take over
someone else's address. Existing vaults do not notice this. To turn it off:
`VAULTX_VAULT_REQUIRE_VERIFIED_EMAIL=false`.

### Authentik stays in charge

On every access token and every refresh Vault-X checks whether the user is still
active. If someone is deactivated in Vault-X, their apps stop working immediately:
sync fails, refresh fails and signing in again is refused. That is also in the
audit log (`vault.login` with outcome `denied`).

## Web vault in Vault-X

On **My vault → Items** you view and edit your vault in the browser, as in
Vaultwarden's web vault: search, favourites, types and folders, creating items
(login, note, card, identity), editing with a password generator, live TOTP
codes, custom fields, attachments, password history and the trash.
SSH keys from the apps can be viewed and edited; with the plugin *SSH vault* you can also create new ones
(see [ssh-kluis.md](ssh-kluis.md)). With **Select** above the list you tick
several items and move them in one go to a folder, the trash or a shared vault;
in the trash you restore them together or delete them permanently. **Check apps…** shows
which apps from ClusterForge and the catalogue do not have an item yet, and creates one (see
[clusterforge.md](clusterforge.md#apps-from-clusterforge-in-your-vault)). Apps and devices,
two-step verification and the master password are on the tab
**Apps, devices and security**.
**Clone** on an item opens a new item with the same content and the name *… - copy*, as in
Bitwarden. Passkeys, attachments and the password history do not come along: they belong to the
original, and the editor says what was left behind. A copy of an item in a shared vault stays in
that vault (in the collections you may edit); if you may not edit anything there, it goes to your
own vault. If the admin hides the item's password, you cannot clone it.
**Generator history…** at the bottom left shows the last 100 passwords and passphrases you generated here with the
generator (also with *Rotate…*), newest first, to copy, as in Bitwarden. They are stored encrypted
with your vault key and only in this browser: not on the server and not in the apps. *Clear* removes
them. In the editor ⚙ > *History…* > *Use* puts a previous password back in the field, handy if you
already set it on the site but the item was not saved. After a change to the generator settings
only the password that stayed for a second counts.
**Generate username** (plugin `gebruikersnamen`, on by default): next to *Username* in the editor
*Generate* creates a username like the username generator of Bitwarden and Vault-X Invuller. With ⚙ you choose the
type: a *random word* from the EFF list (with *Add numbers* four digits after it), a *plus-addressed
e-mail* (`you+k3x9q2ma@example.com`: the mail simply arrives in your inbox, if your mail service knows plus addresses) or
a *catch-all e-mail* (`k3x9q2ma@yourdomain.example`, for your own domain that sends all mail to you). An
address gets 8 random characters or the item's website (`you+github.com@example.com`), so you later see
which site passed on your address. An empty e-mail address means your vault's. Everything happens in the browser: Vault-X sends
nothing out, and only your choice is kept in this browser, never a generated name.
The device list shows per app the version it reports (`Bitwarden-Client-Version`). An app that is
older than the Bitwarden version Vault-X tests on every change (the pinned `@bitwarden/cli` in
CI, now 2026.11.1) gets the notice **older than tested**: update it if something does not work.

The web vault signs in like a Bitwarden client (`/identity/connect/token`, client
`web`): your browser derives the login hash from your master password, gets the
encrypted user key and decrypts and encrypts all items itself, in the same format
as the apps (also items with their own item key; fields the web vault does not show stay when
saving). That is why the following also apply here:

- the limit on wrong master passwords and the vault's two-step verification
  (with "Remember this browser for 30 days");
- the device list: the browser is listed as *Vault-X web vault (Chrome)* and you can
  sign it out there;
- live sync to the apps, and the audit log.

Tokens and keys only stay in the tab's memory. Reloading,
**Lock** or a period of inactivity locks the vault. The web vault needs
HTTPS (WebCrypto), as do the notes.

**Lock after inactivity.** By default after 15 minutes without activity (keys, clicks,
scrolling). Choose it per browser on *My vault* > *Apps, devices and security* > card
**Lock after inactivity**: 1, 5, 15 or 30 minutes, 1 hour or 4 hours. It applies immediately, for the
web vault, Notes and the Configs vault, also in other tabs of that browser. Like Bitwarden's vault
timeout, but without *Never*: another value in the browser storage falls back to
15 minutes. Choose a short time on a shared computer.

### Passkeys (plugin `passkeys`)

Passkeys the Bitwarden apps or extension store with a login are shown with the item under
**Passkeys**: which account on which domain and when created (never the key itself). In
**Edit** you can **delete** one; after *Save* it is gone from the vault (the site still knows it:
delete it there too in your security settings). When saving, sharing with a shared vault and
in the emergency kit, passkeys come along: the web vault re-encrypts them with the item's key,
as the Bitwarden apps do (previously they kept the old key when shared and no longer opened in the
shared vault). Signing in with a passkey from the vault works with the Bitwarden apps and
with Vault-X Invuller (see [invuller.md](invuller.md#signing-in-with-a-passkey-from-the-vault-080-plugin-passkeys)).
With the plugin off the web vault does not show them, but they simply stay when saving.

### Shortcuts and copying from the list

Next to each login item in the list are buttons: 👤 copies the username, 🔑 the password and
⏱️ the current verification code (TOTP), without opening the item. ⏱️ is only shown for an item with
a readable TOTP key. The clipboard is cleared after 30 seconds. An item with *Master
password re-prompt* has no 🔑 and no ⏱️: copy those from the item itself.

| Key | Does |
|---|---|
| `/` | search |
| `Ctrl+O` (`⌘O` on Mac) | open an item by name, username or website (quick switcher, also from the search field) |
| `n` | new login item |
| `j` or ↓, `k` or ↑ | next or previous item in the list |
| `e` | edit the selected item |
| `u` / `p` / `t` | copy username / password / verification code (TOTP) of the selected item |
| `Esc` | leave the search field or close the selection |

While you type in a field or edit an item, the letters do nothing; the browser's Ctrl and
Cmd combinations also keep working (except Ctrl+O outside the editor).

With `j`/`k` the focus also moves to the chosen item, so `Enter`, `u`, `p` and `t` work on it.

**Large vault.** From 150 items in the list the web vault only renders the rows in view (plus some
margin); the scroll bar, `j`/`k`, the quick switcher and the selection work as always, and a screen reader
hears the position in the whole list ("item 2500 of 5000"). Another filter or a new search term
starts at the top. Searching the page with `Ctrl+F` then only finds what is in view: use the
search field (`/`). With 5000 items (CI measures it, `e2e/web_vault_perf_e2e.py`) the list is there just over a
second after unlocking, and searching, switching folders and scrolling respond in under 0.1 s.

The server also stays fast with a large vault: `/api/sync` (what every Bitwarden app requests when
opening and after every push) and `/api/ciphers` with 5000 items in 200 folders answer in a fixed
number of queries, locally in 0.3 to 0.5 s, with about 450 bytes per item on top of the encrypted
content, and compressed (gzip) in less than half. The test `tests/test_sync_large_vault.py`
guards that in CI (at most 4 s, 20 queries and 600 bytes per item).

**Quick switcher (Ctrl+O)**, as in Notes and the Configs vault: type part of the name (letters in
order are enough), the username or the website and press Enter. Without a search term the recently
opened items are at the top (per device, newest first, not the open item), then your favourites, then the
rest by name. An item counts as recently opened if it stays open for a second, so that `j`/`k` through the
list does not count every item. The browser only keeps the ids of the last 30, never names,
usernames or addresses. If the item is not in the list you are looking at (another folder, search term,
archive), the list shows *All items* (or the *Archive*) without a search term. The focus is then on
the item: `u`, `p` and `t` copy right away. The trash does not take part.

### Verification codes (plugin `verificatiecodes`)

On the left under *All items* and *Favourites* **Verification codes** appears as soon as an item has a readable
TOTP key, like the tab in the Bitwarden app on a phone. The list then shows per item the current code
and the seconds left (the last 5 in a different colour); a click on the code copies
it, just like `t` on the selected item. Search works as always. An item with *Master password
re-prompt* shows no code in the list: open the item. If the plugin is off, only
this overview disappears; the code is still shown with every item.

### Generating a password or passphrase

For a password you click *Generate*; with ⚙ you choose the type. A **password** (20
characters by default, with upper case, lower case, digits and symbols) or a **passphrase**: words from the
EFF list (7776 words, like Bitwarden), with separator, capital and a digit. Five
words give about 69 bits, six about 82. Everything happens in the browser; your last choice
is kept in that browser (only the settings, never a password).

## Equivalent domains

With the plugin `domeinen` (on by default) you set up groups on *My vault* > **Equivalent domains**
of domains or IP addresses that count as one site when filling in, like Bitwarden's domain rules.
With the group `example.com, 192.168.1.10` the Bitwarden apps also suggest a login for
`https://vault.example.com` on `https://192.168.1.10`, and vice versa.

- The **Bitwarden apps** compare the base domain (`example.com`, not `vault.example.com`) or the
  IP address, and only for items with the default type *Domain*. The port does not count there. A
  full host name in a group therefore does nothing in the apps.
- **Vault-X Invuller** (0.9.3) stays stricter: the same port, never an https login on an
  http page, and two hosts under the same domain of a group remain different sites. There
  a group may also contain a full host name (`vault.example.com`) for a narrower link.
  See the [Invuller's security rules](invuller.md#security-rules).
- The groups come along with the sync (`domains` in `/api/sync`, not with `excludeDomains=true`). A
  change sends *SyncSettings* to your devices; the apps fetch them on their next sync. An
  app that can change domain rules itself does so via `PUT /api/settings/domains`.
- Bitwarden also has a fixed list of big sites (google.com = youtube.com, ...). Vault-X does not
  ship it: `globalEquivalentDomains` is always empty, and whatever an app sends back about it is
  ignored.
- At least two domains per group, at most 50 per group and 100 groups. Vault-X cleans up: lower
  case, without `https://`, path or port, international names as punycode. An incomplete
  IP address (`192.168.1`) is refused with a clear error.
- If the plugin is off, your groups are kept, but the sync sends an empty list and changing
  is not possible (404).

## Security notices

At the top of *My vault* Vault-X shows what you need to know, instead of an e-mail as Bitwarden does:

- **New device signed in**: an app, extension, CLI or browser signing in for the first time (with
  type, name and IP). The very first device of your vault does not count.
- **Failed sign-ins**: from 3 failed attempts with your master password, with the IP addresses.
- **Emergency access**: your trusted contact requested access, viewed your vault or took it over.
- **Passkey for unlocking linked** (plugin `kluis-passkey`): with name and IP. That passkey opens
  your vault without a master password, so the notice also appears if the plugin has been turned off
  in the meantime. If it is already gone again, the notice says so.

Notices from the last 30 days stay until you click **Seen**; after that only
what is new appears. Everything comes from the audit log and the device list, nothing extra is stored
except the moment of *Seen*. API: `GET /api/v1/me/vault/notices`,
`POST /api/v1/me/vault/notices/dismiss`.

## Password health

In the web vault, on the left under **Health**:

- **Weak passwords**: short, predictable (`qwerty`, `1234`, a year) or a known
  word. A rough estimate in the browser; Vault-X never refuses a password when saving.
- **Reused passwords**: the same password on more than one item.
- **Exposed passwords**: the browser computes the SHA-1 of every password and only sends the
  first 5 characters to Vault-X (`GET /api/v1/password-health/pwned/<5 characters>`). Vault-X fetches
  all hashes with that prefix from Have I Been Pwned (with padding) and the browser checks itself whether the
  rest is among them (k-anonymity). So Vault-X and HIBP never see the password or the full
  hash. Vault-X remembers answers for an hour.
- **Old passwords** (backlog 323): logins whose password has been the same for at least three years,
  the oldest first. *Not changed for at least* sets the term to one, two, three or five years; the
  browser remembers it. Vault-X goes by the date the password last changed (the Bitwarden apps, the web
  vault and Vault-X Invuller record it; a Firefox CSV brings it along), then by the password history,
  and otherwise by the day the item was added, which after an import is the day of the import. A long,
  unique password does not have to change by the calendar: the list is for finding forgotten
  accounts and passwords from before a breach. Everything in the browser; items in the trash do
  not count.
- **Unsecured websites** (backlog 238), like Bitwarden's *Unsecured websites*: logins with an
  `http://` address, where the password travels readable over the network. The list shows the address
  (with *(LAN)* for your own network: private IPs, `localhost`, names without a dot or on `.lan`,
  `.local`, `.home.arpa`, `.internal`); the item itself a link to try the address with `https://`.
  If that works, change the address (*Edit > Website*). On the LAN NPM provides https with its own
  certificate. Everything in the browser, the server sees nothing.

Every item in the lists of passwords has 🔁 **Change password**: it opens the site's
`/.well-known/change-password`, which most big sites redirect to their
change page. The Invuller shows the same button in a notice after filling in (see
[invuller.md](invuller.md#what-0916-adds)).

### Merging duplicate items

Under **Health > Duplicate items** the web vault looks for logins that are about the same thing: the same
username on the same site (or, without an address, the same name and the same password), per
vault. **Merge** keeps the item with attachments, otherwise the newest, and takes over from the others the
addresses, extra fields, notes, passkeys, TOTP and password history; the others go to
the trash (can be restored). Items with attachments never go to the trash. Everything in the
browser: the server only sees ordinary changes.

### Checking, remembering and notifying by itself

- The web vault checks **by itself at most once a day**, in the background after you unlock the
  vault (the server says whether the last check is older than 24 hours).
  *Check again* is always possible.
- After a full check the server only gets **which items** are exposed (ids) and how many
  passwords were checked: no password, no hash and no exposure count
  (`PUT /api/v1/password-health/leaks`, tables `vault_leak_marks` and `vault_leak_checks`).
  That way *Exposed passwords* stays filled after reloading (without a count: *exposed*), and
  SSO > Overview knows it too when the vault is locked.
- An item whose password you change after the check, or that is in the trash, stops counting
  immediately; the next check also cleans it up on the server.
- **Notification**: if a check finds an item that was not exposed the previous time,
  Vault-X sends *Gelekt wachtwoord in je kluis* (exposed password in your vault) via ntfy (priority 3, only the count, no names),
  and *Opgelost* (resolved) when there are no exposed passwords left. Only for the vault of an
  instance admin, like the other notifications about your own vault
  ([ntfy.md](ntfy.md)).
- **Per app**: *Check apps…* puts apps with a weak, reused or exposed password
  at the top, with a badge per problem. SSO > Overview shows the same badges for the
  autofill account and the emergency login of every app (exposed also with the vault locked; weak and
  reused only with an unlocked vault).

To turn it off: `VAULTX_HIBP_ENABLED=false` or Integrations > *Have I Been Pwned* (the button then gives
a notice and the web vault no longer checks by itself). The server must be able to reach
`api.pwnedpasswords.com` over https. If that fails (node without internet,
firewall), *Exposed passwords* shows **Leak check unreachable** with the reason (e.g.
`ConnectError`) instead of an error; the API then returns 503 with `error: leakcheck_unreachable`.
Vault-X remembers that for two minutes: during that time every request fails immediately and the web vault does not check
by itself; after that it tries again. What was exposed stays marked. The e2e tests turn it
off (`e2e/run.sh`) or talk to a fake HIBP in the browser.

### Where can two-step verification be turned on? (plugin `tweestap-mogelijk`)

Like Bitwarden's *Inactive two-step login* report. Off by default: turn it on in
*Settings > Plugins*. Then **Health** also shows **Two-step possible**: logins without a
TOTP key with an address that belongs to a site offering two-step verification with an authenticator app
(also a subdomain: `login.example.com` belongs to `example.com`). The item then shows
*Two-step verification* with a link to that site's guide. Turn it on at the site and store
the key in the item (*Edit > TOTP key*): then Vault-X also fills in the code.

- The list comes from [2FA Directory](https://2fa.directory) (MIT licence), only the sites with TOTP
  (`https://api.2fa.directory/v4/totp.json`). Vault-X fetches it **at most once a week**, and only when
  someone opens *Two-step possible*; an admin can also click *Fetch list now*. The list is stored in the
  database (`twofa_directory`): all nodes show the same one, and if fetching fails, the previous one
  stays and the web vault says why. A failed attempt is remembered for an hour.
- **Your browser compares**: the web vault fetches the whole list from Vault-X
  (`GET /api/v1/tweestap/sites`, with ETag) and compares it with the addresses in your unlocked vault.
  So Vault-X does not see which sites are in your vault; 2FA Directory only sees Vault-X's IP address.
- Addresses on your home network (IP addresses, names without a dot) are never in the list. Only
  guides with `https://` become a link.
- Fetch list now (admins): `POST /api/v1/tweestap/vernieuwen`, with a line in the audit log.
  The server must be able to reach `api.2fa.directory` over https.

## Emergency kit

*Emergency kit…* at the bottom left of the web vault creates two files after your master password:

- `vaultx-noodkit-<date>.json`: your whole vault (without trash and attachments, with passkeys) in
  Bitwarden's *JSON, password protected* format, encrypted with a separate export password
  (AES-256, PBKDF2-SHA256 600,000 iterations). The browser opens the file once more right away
  as a check. Put it on a USB stick.
  With *Also my notes* (on by default if the plugin *Notes* is on) your
  notes come along too: every note as a secure note `folder/title.md` in the folder *Notities (Vault-X)*,
  long notes in parts of at most 5,000 characters (`… (deel 1/3)`), so that Bitwarden
  accepts them. That way you can read them without Vault-X too.
- `vaultx-noodkit-blad-<date>.html`: a sheet to print with the steps to
  restore, the SHA-256 of the file and empty lines for the export password (by hand).
  It contains no secrets.

Restoring works in Vault-X (Bitwarden extension or desktop app: *Import*, or
`bw import bitwardenjson <file> --passwordenv VAR`) and also without Vault-X in Bitwarden or
Vaultwarden. The e2e test imports such a file with the real Bitwarden CLI. Vault-X itself does not see
the export: everything happens in the browser. There is a line `vault.export` in the audit log
with only the number of items and notes (see [Audit log](audit.md#exports-and-imports-of-your-data)).

## Exporting and importing with attachments

Plugin `kluis-export` (on by default). At the bottom left of the web vault:

- **Export…** creates, after your master password, an export of your personal items (without
  trash and shared vaults, with passkeys) in Bitwarden's format:
  - `.zip` with attachments, like Bitwarden's zip export: `data.json` and
    `attachments/<item name>/<file>`, plus `LEESMIJ.txt` (`README.txt` in English). For every item
    `data.json` says which files belong to it (`vaultxAttachments`; Bitwarden ignores that field),
    so an import does not need to guess.
  - `.json`: only the items, like the emergency kit.

  **With a password** (default) `data.json` is the *JSON, password protected* export
  (PBKDF2-SHA256, 600,000 iterations) and every attachment is encrypted with its own key that is only
  in that encrypted `data.json`, under a neutral name (`attachments/1/1.bin`): whoever opens the
  zip without the password sees no item or file names. Bitwarden and Vaultwarden
  import `data.json` with the same password; only Vault-X opens the attachments. **Without a
  password** everything is readable in the file, and the web vault warns about that. An attachment
  that fails does not stop the export: it is listed in the summary afterwards.
- **Import…** reads an export from Vault-X or Bitwarden: `.json` (with or without a password, also
  with Argon2id) or `.zip` with attachments. The items are added to your personal vault; existing
  items stay (importing the same export twice gives everything twice). A folder that already
  exists is reused (the same folder from the same vault, otherwise the same name). Items without
  attachments go to the server in large batches, as with `bw import`; items with attachments one by
  one, with every attachment re-encrypted with its own key. With a Bitwarden zip
  Vault-X finds the attachments by the item's name, because Bitwarden puts nothing about it in `data.json`;
  if two items have the same name, the web vault says which ones to check. Attachments that belong to
  no item are collected in the note *Bijlagen zonder item (import `<date>`)* (attachments without an item). An export
  that only opens with your own account (*account restricted* in Bitwarden) is imported with a
  Bitwarden app.
- **Import…** also reads a **CSV** with passwords (backlog 256), like Bitwarden. Vault-X recognises
  the program by its columns:

  | From | Where you create the CSV | What comes along |
  |-----|----------------------|-------------|
  | Edge, Chrome (and other Chromium browsers) | Edge: menu ... > *Passwords* > ... > *Export passwords* (not on a phone); Chrome: Google Password Manager > Settings > *Export passwords* | name, address, username, password, note; `android://` addresses become `androidapp://` |
  | Firefox | `about:logins` > ... > *Export Passwords* | address (the name becomes the host), username, password, when the password last changed |
  | Safari, Passwords (Apple) | File > *Export Passwords* | name, address, username, password, note, verification code |
  | Bitwarden (CSV) | *Export* > `.csv` | folder (from an organization: the first collection), favourite, logins and notes, custom fields, multiple addresses, verification code |
  | KeePassXC, KeePass 1 | Database > *Export* > CSV | group as folder (without `Root/`), verification code (KeePassXC) |
  | 1Password | *Export* > CSV | favourite, archived, verification code, note |
  | LastPass | *Advanced* > *Export* | group as folder, favourite, secure notes as notes |
  | Proton Pass | Settings > *Export* > CSV | vault as folder, logins and notes (no aliases or cards) |
  | Dashlane | *My account* > *Settings* > *Export data* > *Export to CSV*; choose `credentials.csv` from the zip | category as folder, verification code, note; a second and third username as custom fields |
  | NordPass | *Settings* > *Import and Export* > *Export* | folder, extra addresses, verification code, custom fields, secure notes, payment cards (the PIN as a hidden field) and personal info as an identity |
  | RoboForm | *Options* > *Account & Data* > *Export*, format *CSV file* | folder, note; a Safenote becomes a secure note |
  | Another program | any CSV whose first line names the columns | name, address, username, password, verification code, notes, folder, favourite |

  **A program that is not in the list** (backlog 322) works when the first line of the CSV names the
  columns. Vault-X needs a password column together with a name, an address or a username, and
  recognises the usual names in several languages (`title`, `website`, `login`, `password`,
  `wachtwoord`, `Passwort`, `mot de passe`, ...). Before you import, the window says which column
  it uses for what and which columns it leaves out, so you can check. A line without a password,
  username or address but with a note becomes a secure note. If nothing can be recognised, the
  window says so and lists the columns it found.

  A browser CSV has no folders: by default everything goes into its own folder (e.g. *Uit Edge of
  Chrome*, "From Edge or Chrome"), to review. What is already in your vault (same site, username and password) or
  appears twice in the file is skipped by default; the window says how many. A CSV in UTF-8
  (as the browsers create it) or from Excel (Windows-1252, semicolon) both work. **Delete the
  CSV after the import**: all passwords are readable in it. Then also remove them from your browser and
  turn off password saving there, so that [Vault-X Invuller](invuller.md) or the
  Bitwarden extension fills in.

Everything happens in the browser; the server sees nothing unencrypted. The audit log has
`vault.export` with the format, the counts and whether it was encrypted; an import adds
`vault.import` and `vault.item.create`. An export also gives the ntfy notification *Kluis geëxporteerd* (vault exported),
with *ONVERSLEUTELD* (unencrypted) added if it had no password (see [ntfy.md](ntfy.md)).

## Rotating passwords (NPM, Proxmox, OPNsense)

A login item has *Rotate…* (admins only). Vault-X:

1. signs in to the app with the current password (if that fails, it stops here);
2. creates a new 24-character password in the browser and stores it in the item; the old one
   goes to the password history;
3. sets the new password in the app via the API and signs in with it as a check;
4. if the app refuses, the vault item goes back to the old password. With NPM Vault-X also restores
   the app if signing in with the new one fails.

| App | How | Requirements |
|---|---|---|
| NPM | `POST /api/tokens`, `PUT /api/users/<id>/auth` | the item's own account |
| Proxmox VE/PBS | ticket, `PUT /access/password` | realm `pve` or `pbs`; never `root@pam` (break-glass) |
| OPNsense | `GET /api/auth/user/search`, `POST /api/auth/user/set/<uuid>` | fields `vx:opnsense-key` and `vx:opnsense-secret` (an admin's API key); never `root`; test signing in yourself |

If a Vault-X NPM connection uses the same NPM account (same address and user), it gets
the new password too.

Fields in the item: `vx:rotate` (npm, proxmox or opnsense; Vault-X sets it after the first time),
`vx:tls = skip` for a self-signed certificate. The address comes from the item's websites.

The browser may not talk to the apps directly (CSP, and they are on the LAN), so the old
and new password pass once through the Vault-X server's memory. They are not stored
and not logged; the audit (`vault.rotate`) only contains app, user and result.

## Shared vaults (organisations and collections)

A shared vault belongs to an organisation in Vault-X and is an ordinary Bitwarden organisation
for the Bitwarden apps: the extension, the desktop app, the CLI and the mobile apps show the shared
items next to your personal vault.

**Who gets in comes from Authentik.** You are a member of the organisation via the group `vaultx:<org>`,
admin via `vaultx:<org>:admin` or `:owner`, member of a team via `vaultx:<org>/<team>`.
If you remove someone from a group, their access disappears at their next login. Their stored
organisation key stays: if they come back into the group, they have access again right away,
so a hiccup at login does not force anyone to be confirmed again.

**Removing someone from the organisation.** If an admin removes a (manually added) member from the
organisation in Vault-X itself, their stored organisation key and the access to
collections they got personally disappear too, and their apps sync immediately. If they come back later,
an admin has to confirm them again, as with Bitwarden (backlog 156). The shared vault's activity
shows who revoked the key.

**Turning it on (admin, once).** My vault > Items > unlock the web vault > in the sidebar
next to *Shared vaults* click **manage** > *Turn on shared vault*. Your browser creates the
organisation key; Vault-X only gets it encrypted with each member's public key.

**Confirming members.** A new member sees nothing until an admin confirms them (button
*Confirm…* in the same window). That is only possible once the member has activated their vault. When
confirming, your browser encrypts the organisation key for that member. If members are waiting, the
web vault says so at the top after unlocking, with one button to confirm them all
(*Sync* checks again).

**Fingerprint phrase.** Before confirming, the web vault shows five words per member, as Bitwarden does.
The member sees the same words in their own Bitwarden app (*Account security* > *Fingerprint phrase*)
or in the web vault under *Shared vaults* while waiting for confirmation. Compare them together,
for example on the phone, and only confirm if they match. That way you know the public
key Vault-X gave really belongs to that member: whoever controls the server could otherwise slip in their own
key and read along (backlog 187). Your browser computes the phrase itself, from the
key it is about to encrypt for; your own phrase comes from your own private key.

**Collections and permissions.** Per collection you choose per team or per person: read only, read
with hidden passwords, edit or manage. Admins of the organisation always see
everything. If someone has access through several teams, the broadest permission applies.

**Items.** For a new item you choose *Save in* a shared vault and the collections. A
personal item is moved with *Share…*; the previous (personal) version is kept.
Attachments come along: your browser (or the Bitwarden app) re-encrypts their name and key with
the organisation key, the content stays the same encrypted blob. Whoever may edit a shared item
may add or delete attachments; read only = download only. The
attachment quota (`VAULTX_VAULT_ATTACHMENT_STORAGE_MB`) applies per shared vault. In the apps
this works as with Bitwarden (`bw move`, `bw create item --organizationid`,
`bw create attachment`).

**Exporting.** Owners and admins export the whole shared vault from the Bitwarden apps
(*Export*, choose the organisation) or with `bw export --organizationid <id>`. An ordinary member cannot,
as with Bitwarden. The export appears in the activity.

**Activity.** Admins see at the bottom of *manage* who did what in the shared vault: creating,
changing, sharing, trashing or deleting items, attachments, collections and
confirmed members. Vault-X's audit log only stores ids; your browser adds the decrypted
names. The same lines are also on the *Audit* page (the organisation's chain).

## Connecting an app

HTTPS is required: the Bitwarden clients refuse an `http://` server. Behind
Nginx Proxy Manager that is already the case.

| Client | Setting |
|---|---|
| Browser extension, desktop, mobile | When signing in: *Logged in on* → **Self-hosted** → server URL `https://vaultx.example.com` (on your phone: see [bitwarden-gsm.md](bitwarden-gsm.md)) |
| CLI | `bw config server https://vaultx.example.com` and `bw login you@example.com` |

Besides `/api`, `/identity` must also go to the backend. The bundled
nginx configurations (`docker/nginx/default.conf.template` and
`deploy/debian/nginx-vaultx.conf`) do that. Whoever already has their own nginx site
must copy the line `location ~ ^/(api|auth|health|identity)(/|$)`.

Tested with: **Bitwarden CLI 2026.11.1** (full flow in `e2e/bitwarden_e2e.py`,
also runs in CI). The browser extensions and apps use the same client code
and the same protocol, but are not tested automatically yet.

## Signing in via Authentik (plugin `bitwarden-sso`)

With the plugin **Bitwarden apps via Authentik** (*Settings > Plugins*, off by default) the button
*Use single sign-on* (on a phone *Enterprise single sign-on*) works in the Bitwarden apps, as with
Bitwarden and Vaultwarden. Signing in with your e-mail address and master password always keeps
working alongside it.

**Beforehand**

- Your Vault-X account is linked to your Authentik account: whoever signs in to Vault-X via Authentik
  already is. Otherwise link it via the user menu > *Authentik accounts*. An unknown
  Authentik account never gets a new account or a vault.
- You have a vault on *My vault*.
- The app uses Vault-X's address with the domain name as server URL (`VAULTX_PUBLIC_URL`, or an
  address from `VAULTX_EXTRA_ORIGINS`), not the IP address: Authentik only works there.
- Nothing changes in Authentik: Vault-X uses the same callback as the web interface
  (`<address>/auth/callback`).

**How to sign in**

| App | Steps |
|---|---|
| Browser extension, desktop app | Enter your e-mail address, *Use single sign-on*. Your browser opens Vault-X and then Authentik (if you are already signed in there, you see nothing). Then the sign-in goes back to the app; the extension closes the tab itself. |
| Phone (Android, iPhone) | *Enterprise single sign-on*. The app fills in the SSO identifier itself (`vaultx`); if it asks, type `vaultx`. See also [bitwarden-gsm.md](bitwarden-gsm.md#signing-in-through-authentik-plugin-bitwarden-sso). |
| CLI | `bw login --sso`: the CLI opens your browser and waits on `http://localhost:8065` (up to 8070). On a server without a browser: `bw login` or `bw login --apikey`. |

Then the app asks for your **master password** to unlock: that opens your items on your
device, and Authentik does not know it. If you set up a second step on *My vault*, the
app asks for that too, as with a normal sign-in. *My vault* > *Devices* shows **via
Authentik** for such an app, and the audit log `vault.login` with `via: authentik`.

**Does it fail?** The app shows why: the plugin is off, your Authentik account is linked to no
Vault-X account, you have no vault yet, your account is deactivated, or Authentik refused (e.g. no
access to the application). `python -m app.cli doctor --only bitwarden-sso` counts the accounts that
can (see [bewaking.md](bewaking.md)).

**Security**

- Each kind of app only returns to its fixed address: the extension to `/sso-connector.html` on
  Vault-X itself, the desktop app to `bitwarden://sso-callback` or `http://localhost:8065-8070`, the phone
  to `bitwarden://sso-callback`, the CLI to `http://localhost:8065-8070`.
- The code the app gets back works once, for 10 minutes, and only with the PKCE key of
  the app that started the sign-in. Vault-X only stores the hash.
- An app that starts a sign-in itself only gets encrypted data after your Authentik login:
  without your master password it opens nothing, your vault's second step still applies, and *My
  vault* shows **New device signed in** (and ntfy reports it, if that is on).
- What Vault-X deliberately does not do: no *Key Connector* and no *trusted devices* (then the server
  would know or store your key), and no new accounts this way.

## Login with device (plugin `inloggen-met-apparaat`)

With the plugin **Login with device** (*Settings > Plugins*, off by default) you sign in on a
device without typing your master password: another device where you are already signed in
approves. As with Bitwarden and Vaultwarden.

**How it works**

1. On the device that wants to sign in (the browser extension, the desktop app, Bitwarden's web vault or
   the phone app) you enter your e-mail address and choose **Log in with device**. The app shows a
   **fingerprint phrase** of five words.
2. Your other devices get the request: the desktop app and the extension immediately (live sync), the phone with
   a push notification (plugin *Push notifications on phone*) or when opening, Vault-X's web vault at the top of
   *My vault* > *Items* (within 10 seconds). They show the kind of device, the IP address, the time
   and the same fingerprint phrase.
3. If the phrase matches the one on the new device, you approve. The approving device encrypts
   your user key with the new device's public key; Vault-X never sees it. Denying is possible too.
4. The new device opens your vault right away, without a master password. If you set up a second
   step on *My vault*, it still asks for that (like Vaultwarden). *My vault* > *Devices* shows
   **via other device** for that app, the audit log `vault.login` with `via: ander toestel`.

**Approving in Vault-X's web vault.** If your vault is open in Vault-X, a request appears as a yellow
bar at the top of *Items*: which device, from which IP address, when, how long it is still valid and the
fingerprint phrase. **Deny** works immediately. **Confirm** opens a window that shows the phrase once more
and asks for your master password: the web vault only keeps your user key in a form it cannot
read out, and therefore derives it again (as with emergency access). Your password does not leave the browser;
only the user key, encrypted for the new device, goes to Vault-X. The IP address is the
address Vault-X saw for the request, the same as in the audit log.

**Rules**

- Only on a **device that has signed in before** to your vault and is not revoked: like Bitwarden
  (*known devices only*). On a new device you sign in once with your master password; after that
  the app shows the button. A revoked device (*My vault* > *Devices*) can no longer do it.
- A request is valid for **15 minutes**, works **once** and only for the device that made it. Resending
  in the app replaces the previous request. At most 5 requests at a time per vault, and 10 per
  quarter hour per IP address.
- An error on this path does not reveal whether an account exists. A wrong access code counts towards the limit
  on failed sign-ins per IP address and towards the vault's temporary lockout.
- Vault-X refuses approving the old way (with the master key, apps from before 2024): update the app.
- **Always compare the fingerprint phrase.** Deny a request you did not make yourself: whoever made it
  has your e-mail address and one of your device ids, but nothing without your approval.
- No approval by an admin (*Trusted Device Encryption*): `/api/auth-requests/admin-request`
  does not exist.

**The new device's WebSocket.** The extension, the desktop app and Bitwarden's web vault
wait for the answer via `/notifications/anonymous-hub` (WebSocket, without a token). If NPM has
*Websockets Support* on, that works by itself. With your own `location` for `/notifications/hub` in
Advanced, `/notifications/anonymous-hub` must also get the upgrade: *System status* reports it (check
`live-sync`) and **Repair** sets the block `vaultx:websockets` with both paths. The phone apps poll for the
answer themselves and do not need it.

## Unlocking with a passkey (plugin `kluis-passkey`)

With the plugin **Unlock vault with a passkey** (*Settings > Plugins*, off by default) a
passkey opens the web vault, *Notes* and the *Configs vault* without typing your master password. Like
Bitwarden's *Log in with passkey*. Your master password always keeps working. All kinds of passkeys
side by side: [passkeys.md](passkeys.md).

**Which passkey.** A passkey with the WebAuthn extension **PRF**: a YubiKey 5 (firmware 5.2 or
newer), Google Password Manager on Android, the iCloud Keychain (iOS and macOS 18 or newer),
Windows Hello on Windows 11, or a password manager that passes PRF through. If the passkey cannot do it,
Vault-X says so when linking and stores nothing. As with the second step, a passkey only works
on Vault-X's domain name, not via an IP address.

**Linking.** *My vault* > *Apps, devices and security* > card **Unlock with a passkey** >
**Link passkey**: a name, your master password and, if two-step verification is on, a code from the
app or your recovery code (leave empty = confirm with a linked security key). Then your
browser asks for the passkey, sometimes twice: once to create it and once to read its key.

**Unlocking.** On *Items*, *Notes* or the *Configs vault* there is a button
**Unlock with a passkey** next to **Unlock**. The passkey asks for its PIN, fingerprint or face; the vault's second step
does not come on top (the passkey and your Vault-X session are already two, as with Bitwarden).
*Devices* shows **via passkey** for that web vault; the audit log writes `vault.login` or `vault.unlock`
with `via: passkey` and the passkey's name.

**How it works.** A passkey with PRF always gives the same 32 secret bytes for the same input. Your
browser stretches them (HKDF-Expand, like a master key) and wraps your user key with them (EncString type
2). Vault-X only stores that wrapped result with the passkey and never sees the 32 bytes: the browser
sends no extension results along, and the server throws them away if a client does anyway.

| Who has | Can |
|---|---|
| a database dump | nothing: the wrapped key needs the passkey |
| your Vault-X session | nothing: the passkey with PIN or biometrics is missing |
| your Vault-X session and your master password | not link a passkey without also your second step |
| your passkey, without a Vault-X session | nothing: only a session gets a challenge |

**Rules**

- Linking requires the master password (the browser needs your user key) and, if it is on, the
  second step: otherwise a new passkey would bypass it. An error counts towards the vault's temporary
  lockout, as does a passkey that is not accepted.
- User verification (PIN or biometrics) is required, when linking and unlocking. At most 10
  passkeys per vault.
- **Changing the master password**, replacing the vault key, taking over emergency access or emptying the
  vault removes all unlock passkeys: link them again afterwards.
- Removing a passkey is always possible, without a master password: that only closes a way in.
- Every new passkey appears in the **Security notices** at the top of *My vault* (with name and IP)
  and, if ntfy is on, as the notification **Passkey om een kluis te ontgrendelen gekoppeld** (passkey for unlocking a vault linked; priority 3,
  without the name of the passkey or of whom). Was it not you: remove it and change your master password.
- Only for Vault-X's web interface. The Bitwarden apps do not know this (Vault-X refuses `grant_type=webauthn` with
  a `client_id` other than `web`).

## API key for the CLI (`bw login --apikey`)

For scripts on a server, without a master password in the shell history when signing in.
*My vault > Apps, devices and security* > card **API key for the Bitwarden CLI**: enter
your master password and choose *Show key* (the first time it is created) or *New
key* (the old one stops working immediately). The Bitwarden apps can show it too.

```bash
export BW_CLIENTID=user.…  BW_CLIENTSECRET=…
bw config server https://vaultx.example.com
bw login --apikey
export BW_SESSION=$(bw unlock --passwordenv BW_PASSWORD --raw)
```

As with Bitwarden, signing in with the key asks for no second step; the vault stays encrypted
until `bw unlock` with the master password. Wrong attempts count towards the temporary lockout,
and every login is in the audit log (`vault.login`, method `api_key`). Vault-X stores the key
encrypted with the server key.

## Send: share text or a file via a link

Passing a password or wifi code to someone without a Vault-X account: create a **Send** in the
Bitwarden extension, the desktop or mobile app, or with the CLI. The recipient opens the link in the
browser (a public Vault-X page, without signing in) or with `bw send receive`.

Also without an app: in the web vault (**My vault > Items**, button **Sends…** at the bottom left) you create a
text or file Send, copy the link and delete Sends. The file is encrypted in your browser
before it leaves.

### One-time link and sharing a vault item

- **One-time** (tick box on a new Send): the link works once. As soon as the text has been fetched,
  Vault-X wipes the encrypted content from the server; a file after the download (or a few minutes
  after the request, if the download never came). After that the link refuses, even with the right key.
  Via ntfy (plugin *Notifications (ntfy)*) you get *Eenmalige link geopend* (one-time link opened), without name or content.
- **Sharing a vault item**: on an item **Share via link…**. You choose which fields come along
  (by default username, password and website; TOTP secret, custom fields and notes only
  if you tick them; `vx:` fields never), how long the link is valid (1 hour to 30 days),
  one-time (on by default), a password and whether the content only shows after a click. The
  recipient sees every field with its own copy button. What the admin of a shared vault
  hides (password, hidden fields) you cannot share.
- **A click first**: a link that only works a limited number of times only opens on the public
  page after **Open**. That way a link preview in a chat app or a virus scanner in
  your mail does not use it up.
- **Overview of links** (in **Sends…**): *Open links* with when created, until when they
  work and when last opened, with **Revoke** (the link stops working immediately and the content
  is gone); *No longer open* with what was opened, used up, expired or disabled, and **Clean up
  all**.
- A Bitwarden app sees a one-time Send as a Send with a maximum of 1; after opening, the text is
  empty and you can no longer change it. If you set another maximum in an app, it is no longer
  one-time.

```bash
bw send -n "Guest wifi" --maxAccessCount 3 --deleteInDays 2 --password summer "wifi-secret-2026"
bw send receive 'https://vaultx.example.com/#/send/<id>/<key>' --password summer
bw send -n "Quote" --deleteInDays 7 -f quote.pdf          # share a file
bw send receive '<link>' --output ./quote.pdf
```

- **Encrypted**: the text is encrypted with a key that is only in the #-part of the link.
  Browsers never send that part, so Vault-X (and NPM) never sees the key.
- **Limits**: deletion date required (at most 31 days, then gone), optionally an
  expiry date, a maximum number of opens, *hide* (text only after *Show*) and
  *hide e-mail address*.
- **Password**: the server only gets a PBKDF2 proof, never the password. After 10 wrong
  attempts the Send is closed for a quarter of an hour. A new password invalidates issued access
  immediately.
- **Audit**: `vault.send.create`, `update`, `remove_password`, `delete` and every opening
  (`vault.send.access`, with the recipient's IP address). When a Send was last opened
  is also in the overview of links.
- **Files**: same storage and limits as attachments (`VAULTX_VAULT_ATTACHMENT_MAX_MB` per
  file; together with your attachments within `VAULTX_VAULT_ATTACHMENT_STORAGE_MB`). The server only stores
  encrypted bytes and an encrypted file name. A Send whose upload is not completed
  within the hour is cleaned up by Vault-X. Every download counts as one open
  (`vault.send.access`); the download link itself is valid for a few minutes.
- **Upload size in nginx**: the bundled nginx config allows the same 110 MB for
  `/api/sends/<id>/file/` as for attachments. If Vault-X runs via ClusterForge with its own
  nginx template, set the same line there (see [clusterforge.md](clusterforge.md)), otherwise you get
  *413* for large files.
- **Not (yet)**: e-mail verification of the recipient (Vault-X sends no mail).
- If you want Sends to open from outside while Vault-X is behind Authentik forward auth, let
  `/send`, `/assets/`, `/identity/connect/token`, `/api/sends/access` and
  `/api/sends/<id>/<file>/download` through without forward auth.

## Emergency access

For when something happens to you: a trusted person (someone with their own Vault-X vault) can after a
waiting period **view** your vault, or if you allow it **take it over**. Everything in the web vault,
*My vault > Items > Emergency access…*:

1. **Grant access**: that person's e-mail address, waiting period (1 to 30 days), what that person
   may do (*view* or *take over*) and your master password. Your browser encrypts your user key with that person's public key.
   First compare the **fingerprint phrase** together: five words that person also sees in their own
   Bitwarden app (*Account security* > *Fingerprint phrase*) or here under *Emergency access* in *Whose
   vault can I access*. Only grant access if they match (see *Fingerprint phrase* under [Shared vaults](#shared-vaults-organisations-and-collections)).
2. **Request**: the trusted person chooses *Request access*. A notice appears at the top of your vault
   with *Reject* and *Approve now*. If you do nothing, the request goes through by itself after the
   waiting period.
3. **View**: after that the person sees your items (name, username, password, website),
   decrypted in their own browser. Changing is not possible.
4. **Take over** (only if you chose it): the trusted person chooses *Take over vault…* and a
   new master password. That browser re-wraps your user key with that password (same
   key derivation and e-mail address as you); Vault-X does not see the password. After that your old
   master password no longer works, all your devices are signed out (also *unlock via Authentik*)
   and your vault's two-step verification is turned off, as with Bitwarden. The trusted person
   then signs in to a Bitwarden app with your vault e-mail address and the new password. Your
   Vault-X login via Authentik stays as it is: the person does not get in with that.

You switch from *view* to *take over* (or back) with *Change*; a pending request then lapses
and must be made again.

You can always **close** the access (also after approval) or **revoke** it. Every step is in
the audit (`vault.emergency.grant`, `update`, `request`, `approve`, `reject`, `view`, `takeover`,
`revoke`). If the
trusted person resets their own vault (new key pair), you see *confirm again*.

Unlike Bitwarden: no e-mails but notices in the web vault and, with the plugin
[Notifications (ntfy)](ntfy.md), on your phone: on the request, and with the plugin
[Expiry overview](verloopoverzicht.md) also 1 day before the access opens and when it is open
(urgent with *take over*), with *Opgelost* (resolved) when you handle the request. Those reminders are
only about the vault of an instance admin (the ntfy topic belongs to the instance). The
Bitwarden apps do not show emergency access. Taking over does not remove you from shared vaults: your user key stays the same,
so they simply keep working.

## Vault overview for admins

Instance admins see under **Vaults** (sidebar) per user: vault active and since when,
the key derivation (with a **weak** warning below 600,000 PBKDF2 iterations or 64 MiB Argon2id),
two-step verification (authenticator app, security keys), number of devices, last sync, number of
items (and in the trash), Sends, shared vaults, emergency contacts and whether there is an API key for the CLI.
The vault also shows how many **unlock passkeys** it has (plugin *kluis-passkey*):
those open the vault without a master password. If the plugin is off, the overview adds that they do not
work now. At the top is how many vaults do not have two-step verification yet, and how many have an
unlock passkey.

Never content: no item names, keys or hashes, and no names of security keys or passkeys.
The same data via the API:
`GET /api/v1/admin/vaults?q=&only_vault=true` (admins only). Turning off two-step verification of someone's vault
is done on that user's page.

## What the server sees and stores

| Data | How stored |
|---|---|
| Master password | Never received |
| The client's login hash | Hashed again: PBKDF2-SHA256, 600,000 iterations, own salt |
| User key, private key | Encrypted by the client (EncString type 2), unreadable for Vault-X |
| Items and folders | Encrypted by the client; Vault-X stores them unchanged |
| Item type, folder, favourite, trash, dates | Readable (needed to sync) |

Furthermore:

- Access tokens are JWTs (HS256, key derived from `VAULTX_SECRET_KEY`),
  valid for 60 minutes by default. Refresh tokens are only stored as SHA-256 in the
  database, per device. A device that has not been heard from for 30 days
  must sign in again.
- After 10 wrong master passwords in a row the vault is locked for 15 minutes.
- An unknown e-mail address cannot be told apart from a known address at prelogin, not even
  by computation time. It gets fixed KDF settings that follow from the address itself (an HMAC with
  a key derived from `VAULTX_SECRET_KEY`, like Bitwarden): usually PBKDF2 with 600,000
  iterations, sometimes Argon2id with 3 iterations, 64 MiB and 4 threads. Those are the two settings
  the web vault creates, so an account with Argon2id does not stand out, and the same address always gets
  the same answer (backlog 157). Whoever chose other values via the API does stand out.
- Every login (also failed ones) and every change to items and folders goes into the
  audit log, without content.
- No API response is cached: every response gets
  `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`, as with Vaultwarden
  (only icons and files that never change may be cached).

Settings (environment variables):

| Variable | Default | |
|---|---|---|
| `VAULTX_VAULT_ENABLED` | `true` | `false` turns off `/identity` and the Bitwarden `/api` |
| `VAULTX_VAULT_ACCESS_TOKEN_MINUTES` | `60` | Access token lifetime |
| `VAULTX_VAULT_DEVICE_IDLE_DAYS` | `30` | After that, sign in again |
| `VAULTX_VAULT_MAX_FAILED_LOGINS` | `10` | Wrong attempts before lockout |
| `VAULTX_VAULT_LOCKOUT_MINUTES` | `15` | Lockout duration |

In addition the token endpoint throttles per IP address: after 30 failed attempts (wrong password, wrong
API secret, unknown or wrongly protected Send) within a quarter of an hour Vault-X refuses that address
for a quarter of an hour, with `Retry-After`. Asking for a second step or an expired refresh token does not
count. The counter lives in the node's memory; behind the ClusterForge VIP that is the active
node. The IP comes from NPM via `set_real_ip_from` (see #84).

The *prelogin* (`/identity/accounts/prelogin`, the KDF settings of an e-mail address, queried without signing
in) has a rate limit: 60 requests per minute per IP address, above that `429` with
`Retry-After: 60` (backlog 148, like Vaultwarden 1.37.3). An app asks once per
sign-in. The counters forget an address without attempts in the last hour, so memory does not
grow with every new IP address.

## Importing

Importing works from the apps as with Bitwarden: in the browser extension or
desktop app via *Import*, or with the CLI:

```bash
bw import bitwardenjson export.json      # e.g. an export from Vaultwarden
bw import lastpasscsv lastpass.csv       # any format the Bitwarden apps know
```

The app encrypts everything before sending; Vault-X stores the items and folders in
one go (all or nothing). An import of a few thousand items goes in one request;
nginx lets up to 110 MB through on `/api/ciphers/import` for that.

## Website icons

The apps show the website's icon next to each item. Vault-X fetches it itself
(`/icons/<domain>/icon.png`), so no external service sees which sites are in your
vault. To protect your network:

- private addresses (192.168.x.x, 10.x, ...) only for domains Vault-X knows from
  your NPM connections or the catalogue, so your own apps still get an icon;
- the address is checked right before connecting, also after a redirect;
- no SVG, at most 256 kB, 5 seconds; results are kept for a week (a missing
  icon for an hour).

**Your own apps behind Authentik.** If an app has forward auth, its domain name redirects
to Authentik's login page. That is why for apps from NPM Vault-X first tries the
internal address NPM forwards to (forward host and port), and for catalogue apps with their
own port (e.g. Proxmox on `:8006`) that URL. On those internal addresses Vault-X does not check the
certificate (often self-signed); it only fetches images there. Your own app that
redirects to another host never gets that other host's icon.

**No icon** (or an IP address): Vault-X returns a neutral grey dot instead of a
404.

The error `insertBefore ... NotFoundError` in `bootstrap-autofill-overlay.js` comes from the
Bitwarden extension's own autofill menu (a page that replaces its DOM while the menu
appears); Vault-X can do nothing about it and filling in simply keeps working.

`VAULTX_VAULT_ICONS=false` turns this off (the apps then show a default icon and
Vault-X makes no outgoing connections). The backend does need outgoing access
on port 80/443.

## Attachments

Adding, opening and deleting attachments works in all apps and in the CLI
(`bw create attachment --file ... --itemid ...`). The app encrypts the file
and the name; Vault-X stores the encrypted blob in PostgreSQL (so it is included in the
nightly backup). Downloading happens via a link with a short-lived,
signed token, because the apps send no login there.

| Variable | Default | |
|---|---|---|
| `VAULTX_VAULT_ATTACHMENT_MAX_MB` | `100` | Maximum per file (Bitwarden: 500) |
| `VAULTX_VAULT_ATTACHMENT_STORAGE_MB` | `2048` | Total per user, and per shared vault |

Whoever uses their own nginx site must copy the location for
`^/api/ciphers/(import$|[^/]+/attachment)` with `client_max_body_size 110m`
from `deploy/debian/nginx-vaultx.conf` (`update.sh` does that itself).

## Two-step verification

On **My vault → Two-step verification**: enter your master password, scan the QR code
with an authenticator app (Aegis, 2FAS, Google Authenticator, Bitwarden
Authenticator, ...) and enter a first code. You then get a one-time
**recovery code**: keep it outside the vault.

After that the Bitwarden apps ask for a code after the master password. With *Remember me*
a device skips that for 30 days. The CLI: `bw login <e-mail> --method 0 --code 123456`.

*Remember me* lapses on every device as soon as you change the second step: an authenticator app or
security key added or removed, two-step verification off, or a login with the recovery code
(backlog 147, like Vaultwarden). A new master password, *Sign out everywhere* and a
signed-out device also make it lapse. So if you replace an authenticator because the old one may have leaked,
every device asks for a code again. The audit line counts how many devices forgot it.

- A code works only once; wrong codes count towards the lockout
  (10 errors = locked for 15 minutes, together with wrong master passwords).
- The secret is stored encrypted with `VAULTX_SECRET_KEY` in the database.
- Lost your phone: sign in to an app with the recovery code as the code (that turns
  two-step verification off), or turn it off on My vault with master password and
  recovery code.
- Lost both phone and recovery code: an admin turns it off with
  `DELETE /api/v1/users/{id}/vault-2fa`, or on the CT as root:
  `set -a; . /etc/vaultx/vaultx.env; set +a; cd /opt/vaultx/backend` and
  `/opt/vaultx/venv/bin/python -m app.cli reset-vault-2fa you@example.com`.
  The master password is always still needed.

This applies to the Bitwarden apps, extensions, CLI and the web vault on My vault. For
the Vault-X web interface itself Authentik protects your login (and for ordinary accounts
the Vault-X password, optionally with a security key: see docs/accounts.md).

### YubiKey, other FIDO2 keys and passkeys (WebAuthn)

Next to (or instead of) the authenticator app: on **My vault → Two-step verification →
Add key or passkey**, enter a name and your master password and touch the
key. That can be a YubiKey (USB or NFC), another FIDO2 key, or a passkey
(Windows Hello, your phone, a passkey manager). You can link several; preferably link
a second key as a spare. The first second step (key or app) gives the
recovery code; no new one comes when you add something later. How this differs from the other
passkeys in Vault-X: [passkeys.md](passkeys.md).

- **Bitwarden extension** (Edge, Chrome, Firefox): after the master password the extension
  chooses "Security key" itself and opens a tab on Vault-X
  (`/webauthn-fallback-connector.html`). Click *Use security key* there, touch
  your YubiKey, and the extension continues. *Remember this device for 30 days* works as
  with the code. Via *Use another method* you can also give the code from the app or the
  recovery code.
- **Web vault** on My vault: after the master password the browser asks for the key.
- **Mobile apps** use `/webauthn-mobile-connector.html` (in your phone's browser,
  NFC YubiKey or passkey). Not tested with the real apps yet; the authenticator app
  remains the safe choice there.
- **CLI** (`bw`): does not know security keys; use the authenticator app there or
  sign in with the recovery code.

**Only on the domain name.** A key belongs to a domain: by default the host of
`VAULTX_PUBLIC_URL` (e.g. `vaultx.example.com`), or `VAULTX_WEBAUTHN_RP_ID` if you set it
(e.g. `example.com` for all subdomains; do that before you link keys, otherwise they
stop working). If you open Vault-X via the CT's IP address, the browser cannot use the key;
use the code from the app or the recovery code there. Therefore set the Bitwarden apps
to `https://vaultx.example.com` as server URL.

Removing works per key, with your master password plus proof that you still have your second step:
a linked key, the code from the app or the recovery code. If you remove the
last one, two-step verification is off. Using the recovery code, the admin
(`DELETE /api/v1/users/{id}/vault-2fa`) or `app.cli reset-vault-2fa` also remove all
keys. Wrong answers from a key count towards the lockout.

Vault-X only stores the public key and the counter per key. Every challenge is
signed with `VAULTX_SECRET_KEY`, is valid for 5 minutes and works only once.

## Changing the master password

On **My vault → Change master password**. Your browser re-wraps your key
with the new password; your items, folders, attachments and notes simply stay
readable. Unlock passkeys (plugin *kluis-passkey*) are removed; link them again. You can also switch from PBKDF2 to **Argon2id** there (3 iterations,
64 MiB, 4 threads, like the Bitwarden default), which makes cracking a leaked hash
much more expensive. After the change all devices are signed out; sign in there
again with the new password.

Argon2id runs in the browser as WebAssembly; that is why `'wasm-unsafe-eval'` is
in the Content-Security-Policy (it does not allow JavaScript `eval`).

### Weak key derivation

If your vault is below Bitwarden's default, the top of *My vault* > *Apps, devices and
security* shows the card **Your vault is protected more weakly than needed**: PBKDF2 with fewer than 600,000
iterations (e.g. a vault that came along from Vaultwarden or an old Bitwarden account) or Argon2id with
less than 64 MiB of memory (a Bitwarden app can set that). With your current master password and
**Switch to Argon2id** your vault moves to Argon2id with 3 iterations, 64 MiB and 4 threads. Your
master password stays the same and your items stay readable; as with every change of the master
password your devices are signed out and unlock passkeys are removed. The same limit gives
**weak** in the [vault overview for admins](#vault-overview-for-admins).

## Live sync

If you change an item in one app, it shows up in the other right away. The
desktop app, the browser extension and the web vault keep a WebSocket open
to `/notifications/hub` for that (SignalR, as with Bitwarden). Vault-X only sends
*what* changed (which item or which folder), never content; the app then fetches the
item itself. Signing out a device on My vault, changing the master password,
wiping the vault or deactivating the user signs the apps out immediately.

What you need to do:

- **NPM**: turn on **Websockets Support** on Vault-X's proxy host. If *Advanced* has its own
  `location /` that sets `proxy_set_header` itself (e.g. for a CSS theme with
  `sub_filter`, or with `include conf.d/include/proxy.conf`), it does not inherit NPM's websocket rules:
  nginx only takes over `proxy_set_header` from a higher level if a location has
  none of its own. Then add a separate location for the hub in Advanced:

  ```nginx
  location /notifications/hub {
      proxy_set_header Upgrade $http_upgrade;
      proxy_set_header Connection $http_connection;
      proxy_read_timeout 120s;
      include conf.d/include/proxy.conf;
  }
  ```
- **Your own nginx site** (and the nginx on the nodes with ClusterForge): copy the location
  `/notifications/` from `deploy/debian/nginx-vaultx.conf` (`update.sh` does that itself).

**With one click**: if the notice **npm … websockets** on *System status* has the button
**Repair…**, Vault-X does it for you via NPM management (preview, check and rollback; see
[bewaking.md](bewaking.md)).

**Checking**: `python -m app.cli doctor` and *System status* do a WebSocket handshake via
`VAULTX_PUBLIC_URL` (check `live-sync`, see [bewaking.md](bewaking.md)) and read Vault-X's proxy host
in NPM (`npm … websockets`). If Vault-X's log shows `GET /notifications/hub` with
404, a proxy dropped the upgrade; the check says which one. Without a valid token the
hub refuses with 401 and the header `X-VaultX-Hub`, just as Bitwarden does with 401.

Without a WebSocket everything keeps working as before: the apps sync when
opening, after unlocking and periodically.

- The notifications go via PostgreSQL (`NOTIFY` in the same transaction): only after a
  successful change, and also with several Vault-X instances.
- The apps put their access token in the URL; nginx does not log that location and
  Vault-X replaces the token with `***` in its own logs.
- **iPhone and Android** hear it via push notifications from Apple and Google over Bitwarden's
  relay: only with the plugin *Push notifications on phone* (off by default) and a free
  installation id and key from bitwarden.com/host (see
  [bitwarden-gsm.md](bitwarden-gsm.md#push-notifications-plugin-push)). Without that plugin the
  mobile apps sync when signing in, regularly while they are unlocked, and with *Sync now* (see
  [bitwarden-gsm.md](bitwarden-gsm.md#syncing-without-push)).

## Forgotten master password

Nobody can recover it, not even an admin. So create a **recovery key** in time:
*My vault > Apps, devices and security > Recovery key*. With your master password the
browser creates a key of 52 characters (32 random bytes in base32) that you see once and
print. From that key the browser derives two things (HKDF-SHA256): a key that wraps your user key,
and a proof. Vault-X only stores the wrapped user key and a SHA-256 of the proof
(table `vault_recovery_keys`, migration 0083); without the sheet Vault-X can do nothing.

Forgotten? Sign in to Vault-X, go to the same card (or click *Forgot master password?* on
the unlock screen) and type the recovery key and a new master password. That only works within
10 minutes after signing in; after 5 wrong keys wait a quarter of an hour. After that all devices are
signed out, Vault-X sends an ntfy warning, and the recovery key stays valid. After a
key rotation an old recovery key no longer works: create a new one then. Whoever has your recovery key
and can get into your Vault-X account can replace your master password: so keep it apart from your
computer.

Without a recovery key you can delete the vault on **My vault** and activate it again; all
items are then lost and all devices are signed out. If you had set up [emergency access](#emergency-access) with
*take over*, your trusted person can set a new master password and your
items are kept.

## Known limitations of this version

Deliberately not built yet, proposed in this order:

1. Two-step verification via e-mail, Duo or Yubico OTP (the latter needs Yubico's cloud API;
   a YubiKey does work as a FIDO2 key, see above).
2. Bitwarden **v2 accounts** (XAES-256-GCM, COSE, signing keys, security state). Since
   Bitwarden 2026.11 *new* accounts on bitwarden.com get that encryption; existing
   accounts are converted automatically later, with a protocol Bitwarden has not released yet.
   Vault-X creates vaults itself (v1) and turns on no feature flags (`featureStates` is empty), so the
   apps do not register or upgrade to v2 here. If v2 keys are in
   `vault_accounts.account_keys_v2` anyway, Vault-X passes them on in full in `accountKeys`
   (`signatureKeyPair`, `signedPublicKey`, `securityState`), as Bitwarden does. A real upgrade
   also needs XAES-256-GCM in Vault-X's web vault and Invuller; that follows as soon as Bitwarden releases the
   upgrade protocol.

**Replacing your vault's key** (key rotation) is possible since #329/#330 in Vault-X's
web vault, not from a Bitwarden app: see [sleutelrotatie.md](sleutelrotatie.md). After that all
apps are signed out; sign in again.

Signing in to the Bitwarden apps via Authentik is possible since #300-#302 (see
[Signing in via Authentik](#signing-in-via-authentik-plugin-bitwarden-sso)).

## Keeping up with compatibility

The Bitwarden clients change monthly. Vault-X reports server version `2026.6.0` in `/api/config`;
the clients turn features on based on that.
The pinned version CI tests every PR with is in `.github/bitwarden-cli-version`. It equals
`BITWARDEN_TESTED` in `backend/app/services/vault_auth.py`; with it *My vault* >
devices shows *older than tested* for older Bitwarden apps. A test keeps the two equal, and
`python .github/scripts/bitwarden_tested.py <version>` raises them together, with the tested version in
this page, the README and `e2e/README.md`.
If a new client does not work: run `e2e/bitwarden_e2e.py` with `E2E_SERVER_LOG=info` and look in the
server log for 404s on endpoints the new client expects.
That is how, for example, `POST /api/accounts/key-management/user-key-id` was discovered: CLI
2026.9.1 refuses to sign in without that endpoint.

Every Monday the workflow **Latest Bitwarden CLI**
(`.github/workflows/bitwarden-latest.yml`) runs the same test with `@bitwarden/cli@latest`. If it fails,
GitHub mails you; the run summary shows the version and which endpoints gave 404 or 405,
and the server log is attached to the run as an artifact. With *Run workflow* you can also start it yourself,
e.g. before updating the Bitwarden apps.

If a version newer than the pinned one passes, the job *bump* opens a PR
*Bitwarden CLI &lt;version> as the tested version* (branch `bitwarden-cli/<version>`). That PR raises both
together, and the job starts CI for it with *Run workflow*: a PR the workflow opens itself does not start
CI. Only that job may write, and it installs nothing from npm. It also pushes no
workflow file: the workflow's token may not.

To be able to open the PR, *Settings > Actions > General > Allow GitHub Actions to
create and approve pull requests* must be on in the repo. If it is off, the branch is still ready, and
the run summary gives a link to open the PR yourself.

## Endpoints

`/identity/accounts/prelogin/password` (and the old `/prelogin`),
`/identity/connect/token` (`password`, also with `authRequest` for *Login with device*, `refresh_token`,
`client_credentials`, `send_access`, with the plugin *Bitwarden apps via Authentik*
`authorization_code` and, for Vault-X's web vault with the plugin *Unlock vault with a passkey*,
`webauthn`), `/identity/sso/prevalidate`,
`/identity/connect/authorize` and `/api/organizations/domain/sso/verified` (same plugin),
`/api/config`, `/api/sync`, `/api/settings/domains` (equivalent domains), `/api/accounts/profile`, `/api/accounts/revision-date`,
`/api/accounts/key-management/user-key-id`, `/api/accounts/verify-password` (older apps, e.g. when
exporting), `/api/accounts/password-hint` (answers that Vault-X stores no hint, the same for every
address), `/api/devices`, `/api/devices/knowndevice` (without the plugin *Login with device* always "no"),
`/api/auth-requests` (`POST` without a token, `GET`, `GET .../pending`, `GET` and `PUT .../{id}`,
`GET .../{id}/response?code=` without a token; plugin *Login with device*),
`/api/devices/identifier/{id}/token` and `.../clear-token` (push token of the mobile apps: stored and
registered with Bitwarden's relay with the plugin *Push notifications on phone*, otherwise accepted and not
stored), `/api/notifications` (the apps' notification centre: always empty, Vault-X notifies via
its own notices and ntfy), `/api/organizations/{id}/export` (whole shared vault, owners and
admins),
`/api/ciphers` (create, read, update, partial update, trash,
restore, delete, move, archive and unarchive, also in bulk), `/api/ciphers/{id}/versions` (Vault-X only:
earlier versions, still encrypted),
`/api/ciphers/import`,
`/api/ciphers/{id}/attachment/...` (v2, upload, download, renew, delete),
`/api/folders`, `/api/sends` (list, create, update, `remove-password`, delete),
`/api/sends/access` (open with a token from `grant_type=send_access`, and the old
`/api/sends/access/{id}`), file Sends (`/api/sends/file/v2`, upload and renew on
`/api/sends/{id}/file/{fileId}`, fetch via `/api/sends/access/file/{fileId}`), `/icons/{domain}/icon.png` and the WebSocket `/notifications/hub`
(SignalR, MessagePack or JSON; `POST /notifications/hub/negotiate`), with the plugin *Login with
device* also `/notifications/anonymous-hub`.

### What the apps request and Vault-X deliberately does not know

The official CLI and the 2026 apps know many more paths (backlog 164: laid next to Vault-X's
routes, with the CLI test on 2026.11.1 without a single 404). What an app needs for a personal
or shared vault is listed above. The rest deliberately does not exist:

| Path | Why not |
|---|---|
| `/api/auth-requests/admin-request` | Approval by an admin belongs to *Trusted Device Encryption*: then the server would store your key. *Login with device* between your own devices does exist (plugin, see above). |
| `/api/two-factor/...` | You set up the second step on *My vault* in Vault-X. E-mail, Duo and Yubico OTP do not exist (see *Known limitations*). |
| `/api/emergency-access/...` | Emergency access is in Vault-X itself (see *Emergency access*). |
| `/api/organizations/...` (members, inviting, policies, *leave*) | Who is a member comes from Authentik or from Vault-X's organisation page. Only `.../export` exists, and `domain/sso/verified` for the SSO identifier (plugin *Bitwarden apps via Authentik*). |
| `/api/ciphers/import-organization` | Importing directly into a shared vault is not possible: import into your own vault and share afterwards (*Share…* or `bw move`). |
| `/api/accounts/password`, `.../kdf`, `.../set-password`, `.../key-management/rotate-user-account-keys` | Master password, key derivation and your vault's key (key rotation, [sleutelrotatie.md](sleutelrotatie.md)) are changed on *My vault* in Vault-X. |
| `/api/accounts/avatar`, `PUT .../profile`, `.../security-stamp`, `.../verify-email`, `.../delete-recover`, premium and invoices | Belong to Bitwarden's web vault or bitwarden.com. Your name comes from Authentik; signing out all devices is possible on *My vault*. |
| `/api/hibp/breach` | Report of the Bitwarden web vault. Vault-X has *Password health*. |
| `/api/tasks`, `/events/collect`, web push | The apps only request them if the server turns them on (*Access Intelligence* of an organisation, `useEvents`, `pushTechnology`). Vault-X does not turn them on. |

Vault-X's own API for the web interface: `GET/POST /api/v1/me/vault`,
`POST /api/v1/me/vault/reset` (delete vault: master password, or without it if you
signed in again within 10 minutes), `POST /api/v1/me/vault/unlock`, `POST /api/v1/me/vault/password`,
`POST /api/v1/me/vault/2fa/{setup,enable,disable}`, `GET/PUT /api/v1/me/vault/domains` (equivalent domains),
`GET/POST /api/v1/me/vault/unlock-passkeys`, `POST .../options`, `POST .../challenge`, `POST .../unlock` and
`DELETE .../{id}` (plugin *Unlock vault with a passkey*, only with a Vault-X session),
`POST /api/v1/me/vault/devices/{id}/revoke` and (admin)
`DELETE /api/v1/users/{id}/vault-2fa`.

## Archiving

The Bitwarden apps (since late 2025) and `bw archive item <id>` archive an item: it disappears
from the list and from filling in, but stays in your vault and in an export. You can bring it back in the
app, with `bw restore item <id>` or in the web vault: *Archive* in the sidebar (appears as soon as something
is in it), then **Unarchive**. The web vault also archives itself (**Archive** on an
item), and the Invuller does not fill in archived items (0.9.1, filter *Archive* on the tab
*Vault*). Health and expiry do count them: the password still exists.

Not for items in the trash (backlog 165). An item of a shared vault is archived, as
in Bitwarden, only for yourself (backlog 168): it disappears from your list, the others in the shared
vault simply see it, and the item itself does not change (no new version, no notification to the
others). That also works with read-only access. Whoever edits such an item takes nobody out of the archive. Sharing an
archived item of your own, or creating an item archived in a shared vault, keeps it in
the archive of whoever did that. If the item is permanently deleted, it also disappears from everyone's
archive. The audit records `vault.item.archive` and `vault.item.unarchive` (for a shared item with
`enkel_voor_jou`, only for you). With the update to migration 0058, items of a shared vault that previously
got an archive date anyway (via the Bitwarden apps, before backlog 165) are back in the list.

## Emptying the trash automatically

By default everything stays in the trash until you delete it permanently. If you want
Bitwarden's behaviour (gone after 30 days), set in the env file:

    VAULTX_VAULT_TRASH_DAYS=30

Every six hours Vault-X then deletes personal and shared items that have been in the trash longer,
with their attachments. As with deleting yourself, an encrypted version is kept
(see below, `item-history` shows them with reason `trash_purge`), every deletion is in the
audit (`vault.item.purge`) and the apps get a notification right away. First see what would go:

    /opt/vaultx/venv/bin/python -m app.cli purge-trash --days 30 --dry-run

Without `--dry-run` the same command cleans up right away, even if the setting is off.

## Previous versions of items (nothing is silently lost)

Since migration `0016_itemversies` Vault-X stores, before every change and before every
permanent deletion, the previous state of an item in `vault_cipher_versions`
(encrypted, like the item itself; the server cannot read them). Per item the
50 newest versions are kept. Deleting a vault also wipes the versions. The versions of an item that was
permanently deleted stay for ever, unless an administrator sets a period in the env file:
`VAULTX_VAULT_DELETED_VERSIONS_DAYS=180` removes them for good 180 days after the item was deleted. An
update never sets this by itself.

**In the web vault**: open an item and choose *Earlier versions…*. Each version says when it was
replaced, by which device, and which fields changed after it. *View* shows the content, with secrets and
notes covered; *Restore…* puts that content back in the item. The content it had until then becomes an
earlier version itself, so you can always go back. Folder, favourite, collections and attachments stay as
they are. Everything is decrypted in the browser. In a shared vault this needs edit rights with visible
passwords, and versions from before an item was shared are not listed.

For an item that is permanently deleted, or to get a copy next to the current item, on the server as root:

    set -a; . /etc/vaultx/vaultx.env; set +a; cd /opt/vaultx/backend
    /opt/vaultx/venv/bin/python -m app.cli item-history alex@example.com
    /opt/vaultx/venv/bin/python -m app.cli item-history alex@example.com --item <item-id>
    /opt/vaultx/venv/bin/python -m app.cli item-restore alex@example.com <version>

`item-history` shows per version when and by which device it was replaced and which
fields were filled in (e.g. `totp`), never the content. `item-restore` restores the version as
an **extra** item next to the current one; nothing is overwritten. Then sync your
apps, see which version is right and delete the other.

Furthermore:

- A save from an outdated copy is refused (the client is then asked to
  sync). The check happens under the lock on the vault and to the millisecond,
  so two simultaneous saves of the same copy cannot both win.
  Newer Bitwarden clients that save via the Bitwarden SDK (e.g. the CLI from 2026.11)
  send the revision truncated to whole seconds; then the check applies to the second. A
  changed item therefore always gets a revision in a later second than its previous one
  (when saving quickly in a row at most a second in the future), so that for those
  clients too two saves of the same copy cannot both win.
- The audit log (`vault.item.update`) records the device, the version number, whether the client
  sent no revision date (`revisiecontrole: ontbrak`, revision check: missing) and which filled-in fields a
  save emptied (`verwijderde_velden`, e.g. `login.totp`). Refused saves are listed
  with `outcome = denied`.
