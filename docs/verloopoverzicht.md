# Expiry overview

One page with everything that expires, and a reminder on your phone (through [ntfy](ntfy.md)) before
it gets there. It is a plugin (`verloopoverzicht`, *Settings > Plugins*): off = no page, no reminders,
and the dashboard reports certificates itself again.

Menu **Expiry overview**, sorted by expiry date: expired (red), within 7 days (orange), within 30
days, fine, does not expire.

## What is in it

| What | Who sees it | Reminders |
|-----|--------------|---------------|
| Certificates of NPM hosts in use | instance administrator | Let's Encrypt: 14, 7 and 1 day ahead (NPM renews by itself around 30 days, so 14 days = renewing went wrong). Uploaded yourself: 30, 7 and 1 day. Expired = **urgent** (the site is down). |
| Certificates in Authentik (*System > Certificates*) | instance administrator | only for what a provider (OAuth2, SAML, LDAP, proxy) or brand uses |
| Vault-X's API token in Authentik | instance administrator | if Authentik shows the expiry date (see below) |
| API keys (`vxk_`, plugin *Dashboard API*) | the owner | about the keys of instance administrators |
| Machine tokens of [App secrets](app-geheimen.md) (plugin *App secrets*) | the owner | about the tokens of instance administrators. Renewing keeps the same token |
| Vault items with an expiry date | the owner | about the items of instance administrators |
| Pending requests for emergency access to your vault (plugin *Emergency access*) | the owner of the vault | 1 day before access opens and when it is open (priority 5 if the trusted person may take over); [ntfy](ntfy.md) already reports the request itself. *Resolved* when you approve, refuse or revoke it. |

Reminders go over ntfy, and that topic belongs to the instance: that is why only about things of
instance administrators. A regular user does see their own API keys and vault items on the page.

## Giving vault items an expiry date

Two ways, in the web vault, the Bitwarden apps or the Invuller:

- a custom field **`vx:expires`** (or the Dutch **`vx:verloopt`**) with a date: `2027-03-31`, `31/03/2027`, `31-03-27`, or only a
  month (`03/2027`, then the end of that month). Handy for a passport, a domain name, a license or a
  token of another service;
- a **card** with an expiry month and year: expires on the last day of that month.

The web vault works that out in the browser and only passes on the **id of the item and the date**
(`PUT /api/v1/verloop/kluis`), after every time the vault is loaded and only if something changed.
Name and content stay end-to-end encrypted: the page only shows the name when your vault is unlocked
in this browser, and an ntfy notification says "Vault item expires" without a name. An item in the
trash does not count.

## Reminders

- Every step once, with the fixed priority table ([ntfy.md](ntfy.md)): 30 days 2 (info), 7 days and 1
  day 3 (warning), expired 4 (degraded), or 5 if the trusted person may take over your vault.
  Priorities below ntfy's minimum priority are not sent.
- **Certificates** (NPM and Authentik) are infrastructure: ClusterForge reports those. The page does
  show them, with *reported by ClusterForge*; only with `VAULTX_NTFY_INFRA` (Vault-X without
  ClusterForge) Vault-X sends reminders about them itself (5 if a site with an expired certificate is
  down).
- **Renewed** (a later expiry date): one notification *Resolved: ...* with the new date. **Gone** (key
  revoked, item deleted, certificate no longer in use): also *Resolved*.
- Every hour one node checks everything. If Authentik is down, Vault-X decides nothing about the
  Authentik rows (no false *Resolved*). If ntfy is not set, Vault-X remembers nothing either: the
  reminders come as soon as ntfy works.
- The notification only says what expires (certificate name, name of the API key) and where you renew
  it, never a person, email address or token.

## Vault-X's Authentik token

Vault-X looks for its own token: it asks Authentik who it is (`/core/users/me/`), which API tokens that
account has, and compares their key (`view_key`, allowed for your own tokens). Found and *expiring*
ticked: that date. If it does not expire, it says "does not expire". If the token may not read that
(or it is a token of another account), it says why, without reminders. You set a new token in
*Integrations > Authentik API* (or `VAULTX_AUTHENTIK_API_TOKEN`).

## What is not in it

- The token of HomeCloud-X and the ntfy token: only HomeCloud-X or ntfy itself knows their expiry date.
- Devices of Vault-X Sync and other Bitwarden apps: their tokens don't expire, you sign them out in
  *Notes* or *My vault > Apps, devices and security*.

## In the database

- `expiry_reminders`: per thing (kind plus id, no personal data) the expiry date and up to which step
  it was reported.
- `vault_expiry_marks`: per user the id of a vault item, the date and whether it comes from the field
  or the card.
