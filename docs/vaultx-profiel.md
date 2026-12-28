# Vault-X profile: syncing bookmarks and settings (plugin `vaultx-profiel`)

With the Vault-X profile, Vault-X Invuller (from 0.5.0) keeps your **bookmarks** and the **extension's
settings** equal across all your browsers: Chrome, Edge, Chromium and Firefox (also LibreWolf and
Zen). Vault-X is the source; your passwords were already in it.

No custom Chromium build needed: it is just the extension.

## Turn it on

1. In Vault-X: **Settings > Plugins > Vault-X profile** is on by default.
2. Per browser: click the Vault-X icon → **Vault-X profile** → tick **Sync bookmarks and settings with
   Vault-X**.

The first time the extension merges what is already in Vault-X and what is in this browser (nothing
gets lost, duplicate bookmarks go in only once). After that it syncs every five minutes and half a
minute after every change to your bookmarks.

## What goes along

| What | How |
|-----|-----|
| Bookmarks bar, other bookmarks, mobile bookmarks, with all folders and the order | Three-way merged (see below) |
| Firefox's bookmarks menu | Goes along between Firefox browsers; Chrome has no menu and leaves it alone |
| Firefox's separators and smart folders (`place:`) | Chrome cannot show them; they stay in Vault-X for your Firefox browsers |
| Extension settings (auto-fill, Enter, notices) | Per setting the last change wins |
| Your choice per site (which item the extension fills when several fit) | Same |

Not: history, open tabs, other extensions, passwords the browser keeps itself or settings of the
browser itself (start page, search engine). Extensions may not read or write those; for a
pre-configured browser you do that with policies (see at the bottom).

Since 2025 Chrome can have two bookmarks bars: in your Google account and only on this device. The
extension syncs the folder where Chrome puts new bookmarks (your account's if you are signed in) and
leaves the other one.

If you also want to see and edit the bookmarks bar in **Links**, turn on *Bookmarks bar in Links* per
browser (plugin `links-bladwijzerbalk`, see
[links.md](links.md#bookmarks-bar-in-links-plugin-links-bladwijzerbalk-experimental)). The profile
then no longer syncs the bar; the rest stays encrypted in the profile.

## Encryption

The extension turns your bookmarks into JSON, compresses it (gzip) and encrypts it with your **vault's
user key**, just like a vault item (AES-256-CBC + HMAC-SHA256, EncString type 2). Vault-X only keeps
that blob, the version number, the size and which device wrote it. Whoever has the database or a
backup does not see your bookmarks.

## Merging

Every browser remembers what it agreed with Vault-X last time (the base). Per folder:

- a bookmark or folder stays if both sides have it, or if one side added it;
- what one side removed and the other did not touch disappears everywhere;
- the order comes from Vault-X, except when Vault-X changed nothing in that folder: then this browser's
  order wins. A new bookmark goes after its neighbour.

A renamed bookmark or a bookmark moved to another folder is "gone + new". If two browsers write at the
same time, Vault-X refuses the second (409) and it merges again with the newest version: no change is
lost.

**Large deletions** wait for you: if this browser would remove at least 20 bookmarks and more than half
in Vault-X (e.g. an empty or new profile), the popup first asks **Apply anyway** or **Restore from
Vault-X**.

## Previous versions

Vault-X keeps the last 20 versions (`VAULTX_PROFILE_KEEP`). In the popup → **Previous versions** →
**Restore** makes an old version the newest, in this browser at once and in your other browsers at
their next round.

## Settings in Vault-X

| Env | Default | What |
|-----|-----------|-----|
| `VAULTX_PROFILE_KEEP` | 20 | This many versions per part are kept |
| `VAULTX_PROFILE_MAX_KB` | 900 | Maximum size of one encrypted version; at most 16384; the supplied nginx configs allow that size for this address. Compressed, well over 10,000 bookmarks fit in it |

API (with the extension's vault token, like the Bitwarden API): `GET /api/vaultx/profile`,
`PUT /api/vaultx/profile/{bladwijzers|instellingen}` with `{ data, base_revision }`,
`GET /api/vaultx/profile/{part}/versions[/{revision}]`. With the plugin off: 404, and the extension
shows that in the popup.

## A pre-configured browser (policies)

For a browser you roll out yourself (like the later media plugin **Browser**, a Chromium in a
container) an administrator can set up the extension in advance. The keys are in
`extension/managed_schema.json`: `server`, `email`, `autofill`, `autoEnter`, `notices`, `profileSync`,
and from 0.6.0 `language`, `theme`, `lockAfter`, `lockAction`, `clearClipboard`, `showIcons`,
`showCardsOnTab`, `showIdentitiesOnTab`, from 0.7.0 `askAdd`, `askUpdate`, `badgeCount`, `contextMenu`,
from 0.8.0 `passkeys`, from 0.9.0 `askInPage` and from 0.9.22 `omnibox`, `totpCopy`, `httpWarning`
and `insights`. What a policy sets is locked in the popup.

Chromium/Chrome/Edge on Linux, e.g. `/etc/chromium/policies/managed/vaultx.json` (Chrome:
`/etc/opt/chrome/policies/managed/`, Edge: `/etc/opt/edge/policies/managed/`):

```json
{
  "3rdparty": {
    "extensions": {
      "<extension id>": {
        "server": "https://vaultx.example.com",
        "email": "you@example.com",
        "profileSync": true
      }
    }
  }
}
```

The id is on `chrome://extensions` (Developer mode). An unpacked extension keeps the same id as long as
it loads from the same folder; in a container that is a fixed folder
(`chromium --load-extension=/opt/vaultx-invuller`).

Firefox, LibreWolf and Zen: `policies.json` (e.g. `/etc/firefox/policies/policies.json`):

```json
{
  "policies": {
    "3rdparty": {
      "Extensions": {
        "vaultx-invuller@vaultx.local": {
          "server": "https://vaultx.example.com",
          "profileSync": true
        }
      }
    }
  }
}
```

Signing in stays a human step: the first time with your master password, after that the extension
unlocks with Authentik (see [invuller.md](invuller.md)). No master password or key is ever in a policy.
Keep the browser profile in the container on a volume, then the sign-in stays.
