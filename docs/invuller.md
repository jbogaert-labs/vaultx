# Vault-X Invuller (browser extension)

Vault-X Invuller fills in your logins from your Vault-X vault automatically, like a
person: username, password and optionally the two-step code (TOTP), and then
Enter. Not through SAML or OAuth in the apps: nothing changes in the apps and in Nginx Proxy Manager.

Works in Chrome, Edge and Firefox (Manifest V3). The code is in `extension/`. ("Invuller" is Dutch for "filler".)

Since 0.6.0 the popup is also a full vault, like the Bitwarden extension: search,
view, create and edit all item types, folders, attachments, trash, generator and
settings, in Dutch or English (see [The vault in the popup](#the-vault-in-the-popup-060)).

## Installing

No Web Store is needed. The easiest way: in Vault-X, menu **Browser extensions**. That page
sees which browser you use, offers the right download, shows which version is in this browser
and which of your browsers need an update.

One source (`extension/`), two packages each with their own manifest (`extension/build.mjs`, built
along with the web interface into `/extensies/`):

| Package | For | Difference in the manifest |
|--------|------|--------------------------|
| `vaultx-invuller-<version>-chromium.zip` | Chrome, Edge, Chromium, Brave, Opera, Vivaldi | `background.service_worker`, managed settings (`managed_schema.json`) |
| `vaultx-invuller-<version>-firefox.xpi` | Firefox, LibreWolf, Zen (140 or newer; Firefox for Android 142 or newer) | `background.scripts`, gecko id `vaultx-invuller@vaultx.local`, `data_collection_permissions` |
| `vaultx-invuller-<version>-store.zip` | Chrome Web Store and Edge Add-ons (administrator, [invuller-store.md](invuller-store.md)) | like the Chromium zip, with `manifest.json` at the top of the zip |

**Chrome, Edge and Chromium**

1. Download the zip (Browser extensions) and unpack it to a fixed folder.
2. Open `chrome://extensions` (Edge: `edge://extensions`) and turn on **Developer mode**.
3. **Load unpacked** and choose the `vaultx-invuller` folder.
4. Pin the extension to the toolbar (puzzle piece → pin).

Updating: unpack the new zip over the same folder and click ↻; you stay signed in. Since
0.9.17 the unpacked extension has a fixed ID (`cknibemnkmmjdcnbknddiffjahcfapea`, from `key` in the
manifest): if you load a new version from another folder, Chrome replaces the old one instead of putting
a second one next to it. Once, at the switch to 0.9.17, you still get a new extension:
remove the old one and sign in again. The
extension itself reports when there is a newer one ([update channel and notice](#updating-update-channel-and-notice-097));
from the Chrome Web Store or Edge Add-ons it updates itself ([invuller-store.md](invuller-store.md)).

**Firefox, LibreWolf and Zen**

- With a version signed by Mozilla in Vault-X: one click on **Install** on
  Browser extensions (Firefox first asks whether the site may install extensions).
- Quick test, any Firefox: `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on**
  → choose the .xpi. Gone after a restart.
- Permanently without a signature: only LibreWolf, Firefox Developer Edition, Nightly and ESR, with
  `xpinstall.signatures.required = false` in `about:config`. Regular Firefox and Zen refuse that.

**Signing for Firefox** (once per version, free and not public): create an API key
on addons.mozilla.org (Tools → Manage API Keys) and set it as repository secrets
`AMO_JWT_ISSUER` and `AMO_JWT_SECRET`; then start the workflow **Sign Invuller for Firefox**
(or run `npx web-ext sign --channel=unlisted` in the unpacked Firefox folder). Upload the
signed .xpi in Vault-X (Browser extensions → Signed Firefox version, administrator). Vault-X
checks that it is Vault-X Invuller and that Mozilla signed it, and serves it publicly at
`/api/v1/browser-extensions/firefox.xpi` (also for a Firefox `ExtensionSettings` policy). Give the
workflow the address of the update channel, and Firefox then updates the Invuller itself
([update channel and notice](#updating-update-channel-and-notice-097)).

## Setting up

Click the Vault-X icon and fill in:

- **Vault-X address**, e.g. `https://vaultx.example.com` (or the LAN address, also with https). Since 0.9.9
  the extension refuses an address with `http://`, except `localhost` and `127.0.0.1`: over http your
  login and your token travel unencrypted over the network. If an http address was still set, it no longer
  syncs until you sign out and sign in again with https (unlocking still works in the meantime);
- your vault **e-mail** and **master password** (the same as in the
  Bitwarden apps);
- if two-step verification is on for your vault, the extension asks for the code
  from your authenticator app (or your recovery code). A security key cannot be used in
  the extension: use the recovery code then, or also turn on an
  authenticator app.

The extension appears in Vault-X under **My vault → Apps, devices and security** as
"Vault-X Invuller (Chrome)" and can be signed out there.

**Signed out by Vault-X** (0.9.4): after a new master password, a new key for your vault
([key rotation](sleutelrotatie.md)), *Sign out everywhere* or when you sign out the device, Vault-X
no longer knows the extension. It then signs out cleanly by itself: the local copy of your vault (encrypted with the
previous key) and the token are gone, and the sign-in screen says why. Sign in again with your
master password. It used to keep showing an error until you signed out yourself, and after a
key rotation it still unlocked with the previous key.

## What happens

- **Syncing** when signing in, when opening the browser, every 5
  minutes and right away on a change (live, like the Bitwarden apps). The
  vault stays stored encrypted in the extension.
- The vault stays **unlocked** until you close the browser, click
  **Lock**, or after the time in *Settings > Security > Lock after*
  without activity (1 hour by default; until 0.9.7 it was 12 hours; also "when the computer locks" or
  "when the browser closes"). Then the extension asks for your master password (or signs you out, if you chose that).
  Unlocking also works when Vault-X is unreachable: the encrypted vault is stored locally.
- **Unlock with Authentik**: if you are signed in to Vault-X through Authentik (with MFA),
  the vault opens by itself, without the master password. After the
  first unlock with your master password the extension registers
  itself for this; the popup then says "Unlock with Authentik
  is on in this browser". The extension never starts an Authentik sign-in by itself: it only
  uses a Vault-X session that already exists in the browser. The popup always shows the unlock
  screen at once and tries Authentik below it (at most 5 seconds). Without a session, or when
  Authentik or Vault-X can't be reached, it says so with **Click here to sign in to Authentik
  yourself**: that opens Vault-X's sign-in page in a tab, which goes to your Authentik, and the
  vault opens by itself once you are back on Vault-X. The master password always works, also
  without Authentik (since 0.9.20). If you sign out of Authentik, or the device is
  revoked, the extension locks. Clicking **Lock** yourself
  keeps the vault closed until you use **Unlock with Authentik** or your master
  password. See [Authentik](authentik.md#opening-the-vault-with-authentik-vault-x-invuller)
  for the rules (MFA, 12 hours, revoking). Since 0.9.12 the browser's half of the key
  only lives in memory, never on disk: after restarting the browser Authentik only opens the
  vault again after one use of your master password or PIN (see *Unlock with PIN*: a
  6-digit PIN can survive a restart).
- **Filling in** on a page with a login form:
  - username and password, then Enter;
  - a two-step login (first username, then password): each
    step separately, each time with Enter;
  - a step with a one-time code: the TOTP code from the item, then Enter;
  - **only after a click** (the default on a new site, since 0.9.10): a small blue Vault-X icon sits
    at the right of the field. A click on it (or arrow down in the field) opens the choice menu with the
    matching logins; only when you choose one does the extension fill in. Until then nothing is in the page
    that a script on that site can read (Invuller round 2, 14/12). Tick *Fill in automatically on this site
    from now on* in the menu, or set it on *Tab* (*Fill in automatically on this site*),
    and that site fills in by itself from then on;
  - **automatically** (a site for which you chose that, or all new sites with *Settings > Filling in >
    Fill in automatically on new sites*): one matching item fills itself in. Several: a small
    choice menu below the field (also with the keyboard: arrow down, Enter). The item you choose
    (in the menu or the popup) becomes the **default for that site**:
    next time the extension fills it in itself and presses Enter, as with
    single sign-on. The popup shows "default on this site" and
    **Forget the choice for this site**;
  - in the popup every matching login has a **Fill in** button, and the shortcut
    *Fill in login* also works on a site that only fills in after a click.
- What you already typed yourself is not overwritten (you then only see the icon).
- *Settings > Filling in > Choice per site* shows the sites where you chose yourself; removing one puts a
  site back on the setting for new sites. Those choices go along with the Vault-X profile.

### Settings in the popup

| Setting | Default | Off |
|---|---|---|
| Fill in automatically on new sites | **off** (since 0.9.10) | only after a click on the Vault-X icon in the field (or **Fill in** in the popup); choosable per site |
| Then press Enter yourself | on | fill in, but do not submit (except items with `vx:enter = ja`) |
| Show notices in the page (e.g. *sign-in failed*) | **off** (since 0.4.1) | no notice in the page; a failed login is shown on *My vault* > *Vault-X Invuller* |
| Also show those questions in the page itself (*Save in Vault-X?*, 0.9.0) | on | only the **+** on the icon and the card on *Tab* |
| Search from the address bar: type `vx` and a space (0.9.22) | on | the keyword only says that the search is off |
| Have the verification code ready to paste after filling in (0.9.22) | on | copy the code yourself (popup, or *Copy all*) |
| Warn when filling in on a page without https (0.9.22) | on | no line in the menu or on *Tab*, no notice after filling in |
| Report to Vault-X which login was filled in where (0.9.22, *Settings > Insights*) | on | this browser reports nothing any more and Vault-X deletes what it reported |

The notices are off by default: notices will go through ntfy. Vault-X itself uses no
browser notifications or web push (the Bitwarden apps also get `pushTechnology 0`: only the live
sync through `/notifications/hub`).

A `vx:enter` field in the item always wins over the second setting.

### Per item

Add a custom field to the item (web vault or Bitwarden app) (the values are Dutch: `nee` = no, `ja` = yes):

| Field | Value | Effect |
|---|---|---|
| `vx:enter` | `nee` | fill in, but do not press Enter |
| `vx:invullen` | `nee` | never automatically; only through the choice menu or the popup |

Items with **Master password re-prompt** are never filled in automatically. In the popup
it does work: after your master password (that item then stays open for 5 minutes, until the vault locks).

## The vault in the popup (0.6.0)

The popup has four tabs at the bottom, like the Bitwarden extension:

| Tab | What |
|---|---|
| **Tab** | The logins for the open page: **Fill in**, copy username, password or verification code, **Copy all** (0.9.6, [paste one after another](#copy-all-paste-one-after-another-096)), *Add login for this site* (name and address are ready). Also your cards and identities (can be turned off in Settings). |
| **Vault** | All items with **search** (name, username, website); in the list you copy a login's username, password and (0.9.6) verification code, or **Copy all**. Further filters by type, folder, shared vault and collection, favourites, the **archive** (0.9.1: what you archived in a Bitwarden app or the web vault; the Invuller never fills that in) and the **trash**. Opening an item shows everything: show or copy the password, the live verification code, open websites, card, identity, SSH key, notes, custom fields, download attachments and the password history. **+** creates a new item (login, card, identity, note, SSH key). |
| **Generator** | Password (length, character types, minimums, without look-alike characters), passphrase (EFF word list) or username (word, plus address, catch-all), with a history that stays encrypted in the browser. |
| **Settings** | Account (sync, lock, sign out), security, filling in, appearance, folders, Vault-X profile. |

You can edit everything the web vault can: all fields, websites with how they are matched, custom
fields, folder, favourite, *master password re-prompt*, clone, move to a shared vault
(with the attachments), to the trash, restore or delete permanently, and
add or delete attachments (up to 100 MB, encrypted in the extension). A changed password
goes into the item's password history (at most 5, like Bitwarden). Everything is
encrypted in the Bitwarden format: the Bitwarden apps and the web vault read it as always.
The popup only sees names and usernames until you open an item; secrets only come
from the background then, and only of that item.

With the icon at the top right the popup opens in its own window; *Tab* then follows the tab
you choose in the browser. Since 0.9.22 the icon next to it opens the same window in the browser's
[side panel](#the-vault-in-the-side-panel).

### Languages

Dutch or English: by default the browser's language (Dutch if the browser is Dutch,
otherwise English), or choose it yourself in *Settings > Appearance > Language*. That applies to the
popup, the choice menu and the notices in the page. Messages that come from the Vault-X server
stay in Dutch.

### Settings (0.6.0)

| Setting | Default | |
|---|---|---|
| Lock after | 1 hour | 1, 5, 15 or 30 minutes, 1, 4 or 12 hours without activity, when the computer locks, or when the browser closes |
| After the timeout | Lock | or *Sign out* (then sign in again with your master password) |
| Clear clipboard | after 30 seconds | never, or after 10 s to 5 minutes, for what you copied with the extension |
| Language | Automatic | Nederlands, English |
| Theme | System | Light, Dark |
| Show website icons | on | icons come from your own Vault-X (`/icons/<host>/icon.png`), never from an external service |
| Cards and identities on *Tab* | on | |

These settings can also be fixed through a policy (`managed_schema.json`).

Since 0.9.8 (Invuller round 2, 14/12) the extension locks after 1 hour without activity by default
(was 12 hours) and clears the clipboard after 30 seconds (was never). Whoever already chose that setting
themselves keeps their choice; only the default changed.

### Permissions

New in 0.6.0: `idle` (lock when the computer locks), `clipboardWrite` and in Chrome
`offscreen` (clear the clipboard from the background) and `unlimitedStorage` (large vaults).
Firefox asks to confirm those permissions when updating.

## What 0.7.0 adds: Send, saving, context menu, shortcuts, PIN, export

### Send

**Send** tab (next to *Vault*): share text or a file (up to 100 MB) safely through a link, as
in Bitwarden. Choose how long the Send exists (1 hour to 30 days; Vault-X allows at most 31 days),
optionally an expiry date, a maximum number of opens, a password, hiding your e-mail address
or temporarily disabling the Send. After saving, the link is on the clipboard (checkbox *Copy link after saving*). The content is
encrypted in the extension; the key is only in the part of the link after `#` and never reaches the
server. Editing, removing the password, copying the link again and deleting work too. If the
`sends` plugin is off, the tab says so.

### Save login or update password

If you type a login yourself on a site where the vault does not have one yet, or a different password than in
the item, the extension icon gets an orange **+**. At the top of the popup it says
**Save login?** or **Update password?** with *Save/Update*, *Edit* (adjust
first), *Not now* and *Never for this site*. Since 0.9.0 the page also asks itself, after a
successful login (see [Save in Vault-X? in the page](#save-in-vault-x-in-the-page-090)).
Rules:

- only if the vault is unlocked and you clicked the button or pressed Enter yourself;
- the suggestion stays for 10 minutes, only in the browser's memory. No answer by then? The password is
  dropped, the icon shows a red **!** and the popup says *Not saved*, with a button to add the login
  yourself;
- *Edit* keeps the suggestion until the form is saved, so closing the popup by accident loses nothing;
- if several items match, the extension does not guess: no suggestion to update;
- not on Vault-X itself, not for LDAP apps (ESSO), not for items you may not edit;
- *Settings > Filling in*: both questions can be turned off separately, and the list *Never ask to
  save* (a site also covers its subdomains).

Every question shows the **name and address** the login is saved under, so you can check them first:

- the name is the host of the page itself. If an item already has that name (another app on the same host), the
  port is added;
- a new login in the popup asks *Is this right?* with name, address and username before it is saved, and says so
  when your vault already has an item with that name;
- in its own window, the extension only uses the tab that is open in the browser, never another one. If that is
  not a web page, there is no suggestion;
- if you signed in somewhere else in the meantime, the button of the old question saves nothing.

When you save a login in the popup:

- **without a web address**, the extension warns and offers the address of the open page. Such a login
  is never filled in and is not listed with the logins of a page. Look for it in *Vault* with the order
  *Last added*;
- **with another verification code (TOTP)** than the item had, or none, it asks first. *Cancel* is the default.

Without a suggestion the icon (blue) shows how many logins match the page (can be turned off in
*Settings > Appearance*).

### Filling in cards and identities

On *Tab* every card and identity has a **Fill in** button: the extension recognises the fields of a
payment or address form (via `autocomplete`, the label, the name or the placeholder): name on the
card, number, expiry date (one MM/YY field or month and year separately, also drop-downs),
security code, brand, and for identities title, first name, middle name, last name or full name,
e-mail, phone, company, address (up to 3 lines), postal code, city, state/province, country,
username, national register, passport and driving licence number. Only in the page and iframes of the same domain: a payment field in
an iframe of another domain is deliberately never filled in. Items with *master password
re-prompt* ask for your master password first.

### Context menu (right mouse button)

Right-click on a page > **Vault-X**: *Autofill*, *Copy username* and *Copy password* (each with the
logins for this page), *Copy verification code* (if a login has one), *Generate password (copied)*
(put it in the field and copy it), *Fill in card* and *Fill in identity*. If the vault is locked,
only *Unlock vault…* is shown. Can be turned off in *Settings > Filling in*. From 0.9.5 also *Save
page in Links…* and (on a link) *Save link in Links…*, see [Saving in Links](#saving-in-links-095-plugin-links).

### Keyboard shortcuts

| Shortcut | What |
|---|---|
| Alt+Shift+V | open the popup |
| Alt+Shift+L | fill in the login on this page (the default item or the only one that matches; otherwise the selection menu) |
| Alt+Shift+G | generate a password, put it in the field and copy it |
| (none) | lock the vault: pick a key yourself |

Chosen so they do not clash with the Bitwarden extension (Ctrl+Shift+L/Y/9). To change them: in
Chrome and Edge via *Settings > Keyboard shortcuts > Change shortcuts* in the popup (`chrome://extensions/shortcuts`,
`edge://extensions/shortcuts`), in Firefox via `about:addons` > gear > *Manage Extension
Shortcuts*.

### Unlock with a PIN

*Settings > Security > Set up unlock with PIN*. As in Bitwarden, the PIN becomes a key that unlocks
your encrypted vault key locally; the PIN never goes to the server. Since 0.9.11 with its own key
derivation: **Argon2id** (3 iterations, 64 MiB, parallelism 4) with its own random salt, also when
your account uses PBKDF2.

- By default the extension asks for your master password after the browser restarts: the PIN key
  then only lives in memory, and the PIN may be anything except empty.
- Without that tick **the PIN survives a restart**. The encrypted vault key is then on disk, and
  whoever copies your browser profile can try PINs on it without the counter. Such a PIN therefore
  has **at least 6 digits** (digits only).
- After **5 wrong PINs** the PIN is gone and your master password is needed. Every attempt counts
  immediately, even if you close the popup halfway.
- Unlocking with Authentik keeps working; a new vault key (e.g. after changing your master
  password) invalidates the PIN.

A PIN from before 0.9.11 moves to Argon2id by itself at the next unlock. If it survived a restart
but does not have 6 digits, it only works until the next restart from then on; *Settings >
Security* says so and offers *Set a new PIN*.

### Exporting the vault

*Settings > Vault > Export vault*, with your master password:

| Format | What |
|---|---|
| **.json (encrypted)** (default) | Bitwarden format *password protected*: encrypted with a separate file password (PBKDF2-SHA256, 600,000 rounds). Bitwarden and Vault-X import it with that password |
| .json | Bitwarden JSON, **unencrypted** |
| .csv | Bitwarden CSV, **unencrypted**; only logins and notes (the extension counts the rest as skipped) |

Only your own items (no shared vaults), without the trash and without attachments, like the
Bitwarden extension. Passkeys are included since 0.8.0 (see below).

### Permissions (0.7.0)

New: `contextMenus` (the context menu). Firefox asks you to confirm it when updating.

### Deliberately not

Creating SSH keys (BACKLOG 118), e-mail aliases via an external service and switching between
several accounts. Passkeys came in 0.8.0, creating passkeys and unlocking with your fingerprint in 0.9.16.

## Signing in with a passkey from the vault (0.8.0, plugin `passkeys`)

The Bitwarden apps store passkeys (FIDO2) with a login in your vault (`login.fido2Credentials`,
every field encrypted with the item's key). When a site asks for a passkey
(`navigator.credentials.get`) and your vault has one for that site, the Invuller opens a small
window **Sign in with a passkey**: which site asks, for which domain, and with which account.
After **Sign in** the extension signs the login with the key from the vault, as a security key
does. The site sees an ordinary passkey sign-in.

- **Other key or this device** hands the request back to the browser (YubiKey, phone, Windows
  Hello). **Cancel** or closing the window = the site gets "not allowed", as when you dismiss the
  browser's prompt.
- If the vault has no passkey for the site, is locked (and unlocking with Authentik fails), the
  setting is off or the plugin `passkeys` is off in Vault-X: the browser answers itself, without a
  window. Picking passkeys in the browser's autofill field ("conditional") also stays with the
  browser.
- An item with **master password re-prompt** first asks for your master password in the window.
- Passkeys you imported from another password manager sometimes have a counter: it goes up with
  every use and is stored in the item. Bitwarden passkeys have none (0).
- Only the main frame of a tab, on https (or `http://localhost`). The passkey's domain must be the
  host or a domain above it (`login.github.com` may use a passkey for `github.com`, not the other
  way round), just as the browser requires. The origin comes from the browser, not from the page.
- The private key never leaves the extension's background: the window only sees names, the page
  only the signature. Vault-X sees nothing new; on **My vault > Vault-X Invuller** a passkey sign-in
  is counted separately (item id and host, no key).

Creating new passkeys is possible since 0.9.16 (see [below](#creating-passkeys)); the Bitwarden
extension and apps also store them in the same vault. In the web vault you see them with the item
(**Passkeys**) and can delete one; they are included when sharing with a shared vault and in the
emergency kit.

**Together with the Bitwarden extension** in the same browser: both see the same passkeys (it is
the same vault) and both catch the site's request. Turn it off in one of them: in the Invuller
*Settings > Filling in > Sign in with a passkey from the vault*, in Bitwarden *Settings >
Notifications > Ask to save and use passkeys*.

Technically: `passkey/page.js` runs in the page itself (MAIN world, before the site's scripts) and
only replaces `navigator.credentials.get`; `passkey/bridge.js` passes the request to the
background (`bg/passkey.js`), which checks everything and signs with `lib/passkey.js` (ECDSA P-256,
WebCrypto). The setting is called `passkeys` (also as an admin policy).

### Permissions (0.8.0)

None new. The two passkey scripts run on the same sites as filling in.

## Save in Vault-X? in the page (0.9.0)

Like the Bitwarden extension: when you sign in with something that is not in the vault yet, the
page asks at the top right after the login **Save in Vault-X?** with the username, the name and the address,
and the buttons **Save**, **Not now** and **Never for this site**. Used a different password than
the one in the item: **Update password in Vault-X?** with **Update** and **Not now**. Chrome, Edge
and Firefox. The suggestion itself is the same as the orange **+** on the icon (above): if you
answer in the popup, the question disappears from the page, and vice versa.

- **Save** creates a login with the site as its name (`newsite.example.com`), the username, the
  password and the address; **Update** puts the new password in the item (the old one goes to the
  password history). Then *Saved in Vault-X* or *Updated in Vault-X*.
- **Not now** (or ×, or Escape) drops the suggestion, also on the icon. **Never for this site**
  puts the site on the list *Never ask to save* (*Settings > Filling in*).
- If saving fails (vault locked, server unreachable) the question says *Not saved* with the reason and
  stays, so you can try again.
- An item with *master password re-prompt* is updated via the icon: the page says so.
- **Only after a successful login.** If the login form of the same site comes back (wrong
  password), the page asks nothing; if you then sign in correctly, it does. A two-step code first?
  Then only on the page after that. In an app without a new page (React and co.) the question
  comes as soon as the login form has disappeared, without a new form or code field.
- Up to 2 minutes after the login, on every page that loads in that time (until you answer).
  After that only the **+** on the icon (10 minutes).
- **Never the password** in the page. On a different site than the one of the login (e.g. back in
  the app after Authentik) only the host, without username or item name.
- In a closed shadow root, only in the main frame; does not take the focus. Only a real click
  counts: a script on the page cannot press *Save*. Since 0.9.2 also not when the page hides or
  covers the question (see [Security rules](#security-rules)).
- Can be turned off in *Settings > Filling in* > *Also show those questions in the page itself*
  (setting `askInPage`, also as an admin policy). If the question to save or update is itself
  off, it does not appear in the page either. Separate from *Show notifications in the page* (off
  by default).
- Turn off the browser's own password manager, otherwise both ask:
  - **Edge**: *Settings and more* (⋯) > *Passwords* > **Ask to save passwords and passkeys** off.
  - **Chrome**: `chrome://password-manager/settings` (*Google Password Manager* > *Settings*) >
    offer to save passwords off.
  - **Firefox**: `about:preferences#privacy` (*Privacy & Security*) > the tick to save passwords
    off.

How it works: the content script reports a submitted login to the background (as since 0.7.0).
After the next page loads, the main frame asks whether there is something to ask, and says
whether a login form or code field is present; the background decides (`VXSave.promptState` in
`lib/save.js`) and only gives host, username and item name. In an app without a new page the
content script watches for up to 15 seconds (with a code field up to 3 minutes) whether the login
form disappears. Saving is done by the background, with the same code as the card in the popup.

### Permissions (0.9.0)

None new.

## Saving in Links (0.9.5, plugin `links`)

Like Linkwarden's browser extension: save a page or link in [Links](links.md), with collection,
tags and a description. Only when the plugin `links` is on in Vault-X (the Invuller knows the
plugins after every sync).

- **Context menu** (right-click) > **Vault-X** > *Save page in Links…*: the page with its title; if
  you had text selected, it becomes the description. On a link: *Save link in Links…* (the link's
  address; Firefox also gives the link text as title). A window opens; if the vault is locked,
  unlock it first.
- **Popup** > *Tab* > **Save in Links** (next to *Add login for this site*).
- The form: address, title, **collection** (with the path, e.g. *Homelab › Proxmox*; the previous
  choice is preselected), **tags** (separated by commas; the most used tags are below to click)
  and description. **Save in Links** creates the link; then *Open in Vault-X*.
- **Already in Links**: the window says so immediately (also when only a trailing `/` or the
  `#` part differs) and fills the form with that link. **Update** changes that link (collection,
  tags, title, description, and the page's address); *Save as new link* creates a second one
  anyway.
- With the Invuller's token (`/api/vaultx/links`), not with the browser session: so it also works
  with only the local login, without Authentik, and does not open a tab to sign in.
- **Privacy**: the Invuller only sends a page's address to Vault-X when you choose *Save in Links*
  yourself (not when opening the popup or another tab), and then in a POST, so it is not in the
  logs of the web server or NPM. What the context menu remembers (address, title, selection) only
  lives in the browser's memory, at most 10 minutes. The audit log says *Link toevoegen* (add link)
  with `via: invuller`.
- Plugin `links` off: no button and no menu, and the window says *Links is off in Vault-X*.

### Permissions (0.9.5)

None new (`contextMenus` and `tabs` were already there).

## Copy all: paste one after another (0.9.6)

For a site or app where the Invuller does not fill in (a form it does not recognise, a field in
an iframe of another domain, an app window): **Copy all** (button with lines in the list of
*Vault* and *Tab*, and under the login when you open an item) queues the username, the password
and the verification code one after another. You simply paste three times:

1. the **username** is on the clipboard right away;
2. paste in the first field: the Invuller queues the **password** (bottom right in the page:
   *password ready to paste (2/3)*);
3. paste in the second field: the **verification code**, only generated now (and again if it
   expires while it is queued);
4. paste in the third field: the clipboard is empty again (*everything pasted, clipboard cleared*).

- Only what the item has, in that order, and at least two of them. Also separately: the button
  **Copy verification code** is now also in the list of *Vault* (it was already in *Tab*).
- After **one minute** without pasting the queue stops and the Invuller clears the clipboard. The
  normal time of *Settings > Clear clipboard* does not apply here.
- A paste only counts in a field of a web page and if it is exactly as long as what was queued:
  if you paste something else in between, the queue does not advance. If you copy or cut
  something else in a page, or use another copy button of the Invuller, the queue stops and what
  you copied stays. Locking or signing out stops the queue and clears the clipboard.
- **What an extension cannot do**: see a paste outside a web page (in another app, the address
  bar, a page of the browser itself such as `chrome://` or `about:`). There the queue does not
  advance; paste there with the per-field buttons.
- The Invuller never reads what you paste, only how many characters. The queue only lives in the
  browser's memory (`storage.session`, like the vault key), never on disk, and the notice in the
  page only names what is queued (*password*), never anything of the item.
- An item from a shared vault whose password you may not see: *Copy all* is not possible (the
  window says so).

### Permissions (0.9.6)

None new (`clipboardWrite` and `offscreen` were already there).

## Updating: update channel and notice (0.9.7)

**The extension reports a newer version.** After every sync and every 6 hours (also when you are
not signed in) the Invuller asks Vault-X which version it offers (`/extensies/versie.json`). If it
is newer:

- an orange **↑** appears on the icon, unless something else is already shown there (such as the
  number of logins for the site);
- the top of the popup says *New version X available (you have Y)*, with a link to **Browser
  extensions** in Vault-X.

**Firefox updates itself.** If the signed XPI contains an update channel, Firefox requests
`https://<your-vaultx>/api/v1/browser-extensions/updates.json` every day and installs the newest
signed version uploaded to Vault-X by itself:

1. **Browser extensions** (admin) shows the address of the update channel.
2. Start the workflow **Sign Invuller for Firefox** with that address as `update_url`, or set it
   once as the repository variable `INVULLER_UPDATE_URL`. `extension/build.mjs --update-url` puts
   it in `browser_specific_settings.gecko.update_url` of the Firefox manifest (https only; the
   address is not in the repo).
3. Upload the signed .xpi in Vault-X. The card shows *Updates itself: yes*.
4. Install that version once with the button on Browser extensions. After that Firefox updates it
   by itself (check right away: `about:addons` → gear → *Check for Updates*).

A version signed without an update channel does not update itself (the card says so): install the
next one by hand once. `updates.json` is public, like the XPI itself, and only contains the
version, the link to the XPI and its sha256. Mozilla can sign each version only once: raise
`version` in `extension/manifest.json` for the next one.

**Chrome and Edge: via the store.** An unpacked extension never updates itself, and Chrome and
Edge only use a custom update channel (`update.xml`) through a management policy on devices in a
domain or under MDM. That is why the Invuller is store-ready: [invuller-store.md](invuller-store.md).
Until it is in a store: the notice above, then unpack the new zip over the same folder and ↻.

### Permissions (0.9.7)

None new (`alarms` was already there).

### Permissions (0.9.13)

`bookmarks` has become an **optional** permission: the extension only asks for it when you turn on
the Vault-X profile (or click *Also sync bookmarks*). Without that permission the profile only
syncs the extension's settings. Whoever already used the profile keeps the permission in Chrome
and Edge; Firefox may ask for it once more after the update. Firefox for Android: from version 142
(`gecko_android.strict_min_version`), the first that knows the built-in data collection
permission (desktop: 140).

Signing out also clears "Remember this device for 30 days" of two-step verification: after
signing in again you type the code again.

### Permissions (0.9.14)

None new. The selection menu, the Vault-X icon and the question *Save in Vault-X?* are in the
browser's top layer (see [Security rules](#security-rules)).

## What 0.9.16 adds

### The generator follows the site's rules

Generating a password in a field (shortcut or context menu) takes `maxlength`, `minlength`,
`pattern` and `passwordrules` into account (like Safari: `required: upper; required: digit;
allowed: lower, upper, digit; max-consecutive: 2`). If a passphrase does not fit, it becomes a
password that does. A password field never gets a username, even if you last chose that in the
generator.

### Notice about a weak, reused or leaked password

After filling in, the Invuller shows a notice at the bottom right of the page if the password is
weak, also belongs to another login, or (plugin `wachtwoordgezondheid`, password health) is in a
known data breach. **Change password** opens the site's change page (`/.well-known/change-password`,
which most big sites redirect to the right page) in a tab next to it. Once per item per day; after
signing in it comes back once more on the next page. The popup shows the same warning with the
item. Can be turned off: *Settings > Filling in* (`healthWarnings`). Which items are leaked, the
extension fetches on every sync (`GET /api/vaultx/password-health/leaks`, ids only); it works out
the rest itself.

### Warning for a vault password on another site (phishing)

If you type a password yourself that belongs to a **different** site in your vault, the Invuller
warns immediately (*Careful: different address*), before you submit. **Change password** opens
the item's site; **This is the right site** remembers the combination in this browser. The
password goes nowhere: the background compares it with the unlocked vault. Not on the address of
Vault-X itself. Can be turned off: *Settings > Filling in* (`phishWarnings`).

### Creating passkeys

When a site asks for a new passkey (`navigator.credentials.create`), the window **Save passkey**
opens: with an existing login (same username first) or as a new login. The key (ES256) is created
in the background and stored in the item right away, as the Bitwarden apps do; the site gets an
ordinary registration (attestation `none`). If the vault already has a passkey the site excludes
(`excludeCredentials`), the site gets `InvalidStateError`. **Other key or this device** hands the
request back to the browser.

### Unlock with your fingerprint, Windows Hello or Touch ID

*Settings > Security > Set up unlock with fingerprint* creates a passkey on this device with the
PRF extension. With its secret output the extension wraps your user key and stores it locally;
Vault-X sees nothing. The locked popup then shows **Fingerprint or Windows Hello**. Also works
after restarting the browser. If you do not change your master password but do change your vault
key (key rotation), it is off until you set it up again. Needs Chrome 122+ or Firefox 150+ (PRF
in an extension); with an IP address as the Vault-X address, Chromium only.

### Permissions (0.9.16)

None new.

## What 0.9.22 adds

### Search from the address bar (`vx`)

Type `vx`, a space and a few letters in the address bar: the browser shows the logins from your
vault that fit, by name, username or site. At most six, the best match first, each as *name
(username) · site*. The site includes the port when it is not the default one
(`pve.example.com:8006`), so several apps on one host stay apart and you can search on a port.

- **Enter** opens the site of the login (its first web address) and fills the login in there,
  like *Fill in* in the popup: also on a site where the Invuller otherwise waits for a click. The
  usual rules still apply, so it only fills in when the page that opens really belongs to that
  login. Alt+Enter opens the site in a new tab.
- A login that asks for the **master password again**, or one without a web address, opens in
  the Invuller's own window instead: there you choose yourself.
- The address bar only gets the name, the username and the site of a login. Never a password, a
  verification code or a note, and nothing at all while the vault is **locked**: Enter then opens
  the window to unlock. With a session at Vault-X, Authentik opens the vault here as well.
- Off: *Settings > Filling in > Search from the address bar*. A browser keeps the keyword of an
  installed extension, so `vx` then only says that the search is off.
- Firefox for Android has no address bar keywords for extensions.

### The vault in the side panel

**Open in the side panel** (the icon with the panel, at the top of the popup) opens the same
window in the browser's side panel (Chrome and Edge 116 or newer) or sidebar (Firefox). It stays
next to the page while you browse:

- *Tab* follows the tab you choose, as the popup in its own window does;
- filling in does not close it, so the next login is one click away;
- it follows the vault: when the vault locks (the timeout, the shortcut, another window) the panel
  shows the unlock screen at once, and unlocking there opens the vault everywhere. Following the
  tab does not count as activity, so an open panel never keeps the vault unlocked longer than the
  time you set.

The browser's own side panel menu opens it too. A browser without a side panel for extensions
does not show the button.

### Verification code ready to paste after filling in

After a login **you chose yourself** (the icon in the field, the choice menu, *Fill in* in the
popup, the shortcut, the context menu or the address bar), the Invuller puts the verification code
of that item on the clipboard and says so at the bottom right of the page: *verification code
ready to paste*. That is for sites that ask for the code in a later step, or in a field the
Invuller does not recognise. It is the queue of
[Copy all](#copy-all-paste-one-after-another-096) with a single step:

- the code is only generated at that moment, and again if it expires while it waits;
- the clipboard is cleared after you paste the code in a field of a web page, after one minute
  without pasting, when the vault locks, and as soon as the Invuller fills in the code itself;
- not after filling in **automatically**: otherwise every page that loads would overwrite your
  clipboard. Not for the LDAP item either, whose code is already part of the password
  (`vx:ldap-mfa = code`);
- off: *Settings > Filling in > Have the verification code ready to paste after filling in*
  (`totpCopy`).

### Warning on a page without https

On an `http://` page, what you fill in travels unencrypted over the network: whoever listens in
(open Wi-Fi, another device on the same network) reads the password and can change the page. The
Invuller does not refuse to fill in there, because a lot of apps in a home network only speak
http, but it says so:

- **before you choose**: a line in the choice menu at the field, and above the logins on *Tab* in
  the popup;
- **after filling in**: a notice at the bottom right of the page, once per site per browser
  session, with **Do not warn for this site again**. *Settings > Filling in > Sites without a
  warning* lists those sites; removing one turns the notice back on there.

Not on this computer itself (`localhost`, `*.localhost`, `127.0.0.0/8`, `::1`): that traffic does
not leave the computer. A login with only an `https://` address is never filled in on http anyway
(see [Security rules](#security-rules)). If the password is also weak, reused or leaked, that
notice comes first. Off: *Settings > Filling in > Warn when filling in on a page without https*
(`httpWarning`). The list of sites stays in this browser; it does not go along with the Vault-X
profile.

### Turning insights off

*Settings > Insights > Report to Vault-X which login was filled in where* (`insights`, on by
default) decides whether this browser reports its fills for the
[overview on My vault](#overview-on-my-vault). Off:

- the browser reports nothing any more (fills, failed logins, sign-ins with a passkey) and throws
  away what it still had to send;
- Vault-X deletes what **this browser** reported earlier (`DELETE /api/vaultx/fill-events`). If
  Vault-X is unreachable at that moment, the extension repeats it on the next sync;
- a failed login is no longer shown on *My vault*; the Invuller itself still does not retry on
  that site.

On again: the browser reports from then on; what was deleted stays deleted. On *My vault*, the
button **Clear insights** on the card *Vault-X Invuller* deletes what all your browsers reported.

### Permissions (0.9.22)

`sidePanel` in Chrome and Edge, to open the side panel from the popup; the browser shows no
warning for it and does not ask to confirm the update. Firefox needs no permission for its
sidebar or for the address bar keyword.

## LDAP apps: one login for all (ESSO)

Apps that sign in via Authentik's LDAP outpost (OPNsense, TrueNAS, Jellyfin, … see
[sso-migratie.md](sso-migratie.md)) show their own login form, but the account is your Authentik
account. Instead of keeping a vault item per app, the Invuller works like an enterprise SSO
agent:

1. On **SSO migration** the card *Automatic sign-in to LDAP apps* appears as soon as an app
   signs in via LDAP. Enter your Authentik username and password and choose the second factor.
   Vault-X stores it as the vault item **Authentik (LDAP-apps)** with the fields `vx:ldap = ja`
   and `vx:ldap-mfa = code|push|nee` (you can also create such an item yourself; `ja`/`nee` are
   the literal yes/no values).
2. On every sync the extension asks Vault-X on which hosts LDAP apps run
   (`GET /api/vaultx/ldap-hosts`: only host names, only apps that really sign in via LDAP and in
   an organisation you are a member of).
3. On such a host, and only if no other item with a matching URI exists, the extension fills in
   that item. With `vx:ldap-mfa = code` and a TOTP key in the item the password becomes
   `password;123456`, as the outpost with MFA expects. With `push` it only fills in the password
   and you approve Authentik's notification on your phone.

The normal security rules apply: exactly the same host (and port if it is in the list), no
foreign iframes, `vx:invullen = nee` and "re-prompt" are respected.

## Account per app from SSO management (0.4.0)

On **SSO management** you choose per app which vault item the Invuller fills in (see
[sso-beheer.md](sso-beheer.md)). The extension fetches that list (only hosts and item ids) on
every sync. On that app's hosts the chosen item wins over an earlier choice in the extension, and
it is also filled in when no item matches on address. Without the plugin `sso-beheer` the list is
empty.

## Vault-X profile: bookmarks and settings (0.5.0)

From 0.5.0 the extension also syncs your bookmarks (bar, folders, Firefox menu) and its own
settings between your browsers, encrypted with your vault key. Can be turned on per browser in
the popup (**Vault-X profile**), with previous versions to restore. Since 0.9.13 the extension
only asks permission for your bookmarks when you turn it on; without it only the settings are
synced. See
[vaultx-profiel.md](vaultx-profiel.md), also for managed settings via policies
(`managed_schema.json`).

On sign-in the extension reports its name and version (`Bitwarden-Client-Name:
vaultx-invuller`, `Bitwarden-Client-Version`); My vault shows them per device. If Vault-X offers
a newer version (`/extensies/versie.json`), the popup says so
([update channel and notice](#updating-update-channel-and-notice-097)). Every
download on *Browser extensions* shows the **SHA-256** (also of the signed Firefox version), to
check with `sha256sum` (macOS `shasum -a 256`, Windows `Get-FileHash`).

## Overview on My vault

Under **My vault → Apps, devices and security** is the card
**Vault-X Invuller**:

- which items the extension filled in over the last 30 days, per host, and how often;
- logins that failed after filling in ("password no longer correct?");
- login items the extension cannot fill in because they have no address, and
  items with only an `http://` address (the password then travels unencrypted
  over the network).

The extension only reports the item id and the page's host (e.g.
`grafana.example.com`), never a name, username, password or
full URL. The card only shows names and the items without an address when the
web vault is open: it decrypts everything in your browser. Vault-X cleans up
anything older than 30 days. If Vault-X is down, the extension sends it later.

Since 0.9.22 you decide yourself: **Clear insights** on the card deletes everything your browsers
reported, and *Settings > Insights* in the extension stops a browser from reporting at all
([turning insights off](#turning-insights-off)).

In the [read API for your dashboard](dashboard-api.md), under `invuller`, are
the number of browsers that unlock with Authentik and the fills of the last
24 hours.

## Security rules

- Only on **exactly the same host and port** as an address (URI) of the item.
  `grafana.example.com` does not fill in on `evil.example.com`, `example.com` or
  `grafana.example.com.evil.test`. An address without `https://` or `http://`
  counts as https.
- An https item never on an http page. On an http page outside this computer the Invuller warns
  before and after filling in (0.9.22, [warning on a page without https](#warning-on-a-page-without-https)).
- **Equivalent domains** (0.9.3, plugin `domeinen`): if two hosts are in one group on *My vault*
  (e.g. `example.com, 192.168.1.10`), an item for `https://vault.example.com` also fills in on
  `https://192.168.1.10`, and vice versa. Only for the default type (*Domain*), and the port and
  the rule above still apply: `https://192.168.1.10:8006` is not included (put such an address as
  a second URI in the item). An IP address in a group only counts exactly, a name also for what is
  below it. Two hosts under the same domain of a group remain different sites:
  `vault.example.com` therefore never fills in on `evil.example.com`. Since 0.9.21 a match
  that only comes from a group is a suggestion: the menu names the group, and only after you
  choose the item on that site does the extension fill there as usual (the list is stored on the
  server, unencrypted). Changing the groups on *My vault* asks for your master password and
  second step. See [bitwarden.md](bitwarden.md#equivalent-domains).
- Never in an iframe of another domain, and never on a page that is itself in
  a foreign iframe. The extension's background checks that with the addresses
  the browser itself gives, not with what the page says.
- At most one automatic submit per site and step per 30 seconds.
  If the same form comes back (wrong password), the extension does not try
  again and shows "password no longer correct?".
- The page only gets the data of the one item being filled in. The
  selection menu, the notice and the question *Save in Vault-X?* are in a closed
  shadow root; that question never shows the password.
- A mouse click on the selection menu, the Vault-X icon in the field or *Save in Vault-X?* only
  counts if the page does not hide or cover them (0.9.2, against clickjacking): not
  transparent, hidden, filtered or clipped (`<html>` neither), not
  covered and not in the first half second. Otherwise nothing happens, and the
  menu says to choose with ↓ and Enter; the keyboard always works. Cards and
  identities are only filled in from the popup. See
  [bitwarden-meldingen-2026.md](bitwarden-meldingen-2026.md).
- Since 0.9.14 the menu, the icon and the question are in the browser's *top layer*
  (popover): no element of the page can lie over them any more, however high
  its `z-index`, and the page's style can no longer make them transparent,
  smaller or shifted. What the page itself puts in the top layer does lie
  above them. Chromium and Edge detect that themselves (IntersectionObserver v2). Firefox
  does not: there every open popover, modal `<dialog>`, every full-screen element
  of the page (also in a closed shadow root) and a running view transition counts
  as covering. If the login form itself is in such a modal dialog, choose with ↓
  and Enter in Firefox.

## When something is down

| What is down | What happens |
|---|---|
| Vault-X | The extension works with the last synced vault. Unlock with your master password. |
| Authentik | Unlocking with Authentik fails; your master password works as always. An open vault stays open. |
| A certificate, a node, NPM | The apps work as always; you can always sign in yourself. The extension is not in the path of a request. |
| The extension itself (disabled) | Nothing changes for the apps; you sign in as before. |

## Testing

```bash
node --test extension/test/*.test.js        # URL rules, TOTP, crypto, vault, generator, translations
cd backend && VAULTX_DATABASE_URL=postgresql+psycopg://vaultx:vaultx@localhost:5432/vaultx_e2e \
  python ../e2e/invuller_e2e.py ../invuller-shots   # the extension in Chromium
# unlock with Authentik, against a real Authentik (see e2e/README.md)
python ../e2e/device_unlock_e2e.py --authentik http://localhost:9000 --authentik-token <token> ../du-shots
```

Argon2id comes from [hash-wasm](https://github.com/Daninet/hash-wasm) (MIT),
`extension/lib/vendor/`.
