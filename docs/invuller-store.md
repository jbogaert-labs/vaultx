# Vault-X Invuller in the Chrome Web Store and Edge Add-ons

Chrome and Edge only update an extension by themselves when it comes from a store. An unpacked
extension (Developer mode) stays on its version; they only use a custom update channel
(`update.xml`) through a management policy, and on Windows and macOS only on devices in a domain
or under MDM. That is why the Invuller for Chromium is **store-ready**: upload it once to the
Chrome Web Store and to Edge Add-ons, and every browser that installed it from there updates
itself. Firefox has its own update channel in Vault-X ([invuller.md](invuller.md#updating-update-channel-and-notice-097)).

Until the extension is in a store, it reports a newer version itself: an **↑** on its icon and a
bar at the top of its window.

## The package

Menu **Browser extensions** (admin), card *Chrome Web Store and Edge Add-ons*:
`vaultx-invuller-<version>-store.zip`, with its SHA-256. These are the same files as the Chromium
zip, but with `manifest.json` at the top of the zip (as the stores want it). To build it yourself:
`node extension/build.mjs out/` builds it along with the rest.

Upload every new version (`version` in `extension/manifest.json`) again; the store reviews it and
then makes it available to every browser.

## Chrome Web Store

1. Create a developer account in the
   [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) (one-time
   registration fee; use an e-mail address you only use for this, it cannot be changed later).
2. **New item** and upload the store zip.
3. **Store listing**: the texts below, the 128 × 128 icon (included in the package), at least one
   1280 × 800 screenshot and a small 440 × 280 promo tile.
4. **Privacy**: the single purpose, the justification per permission, *Remote code*: **No**, the
   data below and the URL of your privacy policy (the *Privacy* page of your documentation site,
   section *Browser extension*).
5. **Distribution**: visibility **Unlisted** (no place in the store, anyone with the link can
   install) or **Private** (only testers or a Google group you specify). For your own Vault-X,
   Unlisted is the simplest.
6. **Submit for review**. Then install the Invuller through the store link and remove the unpacked
   version (you sign in once more).

## Edge Add-ons

1. Register as a developer in [Partner Center](https://partner.microsoft.com/dashboard/microsoftedge/overview)
   (free, as an individual or a company).
2. **Create new extension** and upload the same store zip.
3. **Availability**: **Hidden** (not findable in the store, only through the page link) or Public.
4. **Properties**, **Privacy** (URL of your privacy policy) and **Store listings**: the same texts.
5. **Publish**. Review takes up to seven business days.

Edge also installs extensions from the Chrome Web Store (*Allow extensions from other stores*);
Edge then updates them from that store and you do not need Edge Add-ons.

## Texts for the store page

**Name**: Vault-X Invuller · **Publisher**: jbogaert-labs (the display name of the developer account)
· **Category**: Productivity (Edge: Productivity)

**Short description** (EN, max. 132 characters):

> Fills logins, cards and identities from your own self-hosted Vault-X vault. Unlock with Authentik.

**Short description** (NL):

> Vult logins, kaarten en identiteiten in uit je eigen Vault-X-kluis. Ontgrendelen met Authentik.

**Description** (EN):

> Vault-X Invuller is the browser extension for Vault-X, a self-hosted, Bitwarden-compatible password
> vault. It only works with a Vault-X server you run yourself and talks to no other service.
>
> - Fill logins, cards and identities; copy username, password and verification code
> - Unlock with your master password, a PIN, or your Authentik sign-in
> - Save new logins and updated passwords from the page
> - Sign in with passkeys stored in your vault
> - Generate passwords and usernames, share with Send, save links to Vault-X Links
> - Optional: sync bookmarks and settings between your browsers, encrypted with your vault key
>
> Your vault stays end-to-end encrypted: the server never sees your master password or your items.

**Description** (NL):

> Vault-X Invuller is de browserextensie van Vault-X, een zelf-gehoste kluis die werkt zoals
> Bitwarden. Ze werkt enkel met een Vault-X-server die je zelf draait en praat met geen andere dienst.
>
> - Logins, kaarten en identiteiten invullen; gebruikersnaam, wachtwoord en verificatiecode kopiëren
> - Ontgrendelen met je master password, een pincode of je aanmelding bij Authentik
> - Nieuwe logins en gewijzigde wachtwoorden bewaren vanuit de pagina
> - Aanmelden met passkeys uit je kluis
> - Wachtwoorden en gebruikersnamen maken, delen met Send, links bewaren in Vault-X Links
> - Optioneel: bladwijzers en instellingen syncen tussen je browsers, versleuteld met je kluissleutel
>
> Je kluis blijft end-to-end versleuteld: de server ziet nooit je master password of je items.

## Privacy form

**Single purpose** (EN):

> Fill and save the user's logins, cards and identities from their own self-hosted Vault-X password
> vault.

**Justification per permission** (EN, enter as is):

| Permission | Justification |
|-------------|---------------|
| `storage` | Stores the server address, settings and the encrypted vault cache; the vault key is kept in session storage only. |
| `unlimitedStorage` | The encrypted vault cache (with attachments metadata and passkeys) and the Vault-X profile history can exceed the default quota. |
| `alarms` | Periodic vault sync, the auto-lock timer, clearing the clipboard and the daily version check. |
| `tabs` | Reads the address of the active tab to suggest the matching logins and to open vault items in a tab. |
| `webNavigation` | Lists the frames of a tab to fill only frames of the same origin as the page, never a foreign iframe. |
| `bookmarks` | Optional Vault-X profile: syncs the user's bookmarks between their browsers, encrypted with their vault key. |
| `idle` | Locks the vault when the computer is locked or idle. |
| `clipboardWrite` | Copies a username, password or verification code when the user asks for it. |
| `contextMenus` | Right-click menu to fill a login or generate a password in a field. |
| `offscreen` | Writes and clears the clipboard from the service worker (Chromium has no clipboard API there). |
| `sidePanel` | Opens the vault in the browser's side panel when the user clicks *Open in the side panel* in the popup. |
| Host `<all_urls>` | Detects and fills login forms on any site the user signs in to, and connects to the user's own Vault-X server, whose address the user enters. |

**Data** (Data usage: what the extension processes, only for the user and only towards their own
server):

- Authentication information: logins, passkeys and verification codes from the vault.
- Personally identifiable information and Financial and payment information: identities and cards
  from the vault, to fill in.
- Web history: the host where the Invuller filled a login (on *My vault*) and, with the Vault-X
  profile on, the bookmarks.

Tick the three certifications: not sold, not used for anything other than this purpose, not used
for creditworthiness.

## See also

- [invuller.md](invuller.md): installing, updating, what the extension does and permissions.
- [wat-ziet-de-server.md](wat-ziet-de-server.md): what the server sees of your vault.
