# SSO: overview, migration and SSO plugins

Menu **SSO** with three tabs:

| Tab | Plugin | What |
|-----|--------|-----|
| **Overview** | `sso-beheer` | All apps with the real state from Authentik (this document). |
| **Migration** | `sso-migratie` | Move apps over one by one, break-glass, dry run ([sso-migratie.md](sso-migratie.md)). |
| **SSO plugins** | `sso-plugins` | Your own SSO scripts per device ([sso-plugins.md](sso-plugins.md)). |

A plugin that is turned off disappears as a tab; the menu stays as long as one tab is on. Old
addresses (`/sso-beheer`, `/sso-plugins`) redirect.

Authentik does the SSO itself; Vault-X, Authentik and NPM stay separate pieces. Local login always
keeps working: Vault-X never changes anything in the apps themselves.

## Real state from Authentik

When Authentik is connected (Settings > Integrations, plugin `authentik` on), the overview reads all
**applications and providers in Authentik** every time it opens, including those you made by hand
(e.g. `proxmoxve`, `pbsoidc`, `zabbixsaml`, `truecommandsaml`, `opnsense-fw2`): method (OIDC, SAML,
LDAP, forward auth), redirect URIs, external host, client id (never the secret) and the groups with
access. Vault-X asks for the full list (`superuser_full_list`); if Authentik still does not show every
application to the token (apps only for a group such as `homeassistant-admins`), they come from the
providers (`assigned_application_slug`), so every app with a provider is listed. If the token lacks a
read permission, only that part is missing and the top says which (e.g. *Read policy bindings*:
groups unknown). Vault-X links them to the apps from the catalog by slug (what you entered under
*Set up* or what Vault-X created itself) and otherwise by host. Apps that only exist in Authentik are
listed too (*only in Authentik*); with *Set up* > *Add to catalog* they get an autofill account and
emergency login.

**Does it work?** (column *Works*, instance admin) checks per Authentik app, read-only:

- OIDC: Authentik's discovery (`/application/o/<slug>/.well-known/openid-configuration`) and at
  least one redirect URI;
- SAML: the metadata (`/application/saml/<slug>/metadata/`);
- forward auth and LDAP: the provider is in an outpost;
- a group is bound (without a group, everyone with an Authentik account gets in: *warning*);
- the address of the app answers from Vault-X (only the status code: an app that streams forever,
  such as a camera or IPTV, does not hold up the check).

The page checks in chunks of ten apps (two at a time) and fills in the column as soon as a chunk is
done; the button shows the progress (*Checking… (40/95)*). One app never takes longer than 15
seconds: after that it shows *Check aborted* for that app and the rest continues. An odd address (a
regex as redirect URI, an invalid host name) or an unexpected error becomes a *warning* on that one
app. If a whole chunk fails (e.g. a proxy in between returns an error or time-out), those apps show
*check failed* with the reason and a notice appears above the table; *Check again* retries
everything. After *Apply in Authentik* only that app is checked again.

**Change in Authentik**: under *Set up*, per Authentik app, the address (launch URL), the redirect
URIs (OIDC), the external host (forward auth) and the groups. First *Preview* (changes nothing),
then *Apply in Authentik*. Vault-X refuses to remove the last group (then everyone gets in) and the
last redirect URI (then sign-in stops working). Every change is in the audit log
(`sso_beheer.authentik`).

**Icons** (backlog 268): Vault-X already knows the icon of your own apps (the same as next to your
vault items, `/icons/<domain>/icon.png`, fetched from the app itself via the address NPM forwards
to). **Icons from Vault-X…** at the top shows the apps in Authentik without an icon for which Vault-X
knows one, and sets them with **Set in Authentik**; per app it can also be done under *Set up*
(*Set Vault-X icon*). An app that Vault-X creates in Authentik itself (*Protect with Authentik*,
auto-login) gets it right away. Rules:

- an icon already in Authentik always stays; Vault-X also leaves alone an app that its token does not
  see in the application list;
- Authentik shows the icon from the address of Vault-X (`VAULTX_PUBLIC_URL`), so only if that is an
  https address, and only if Vault-X really found an icon (otherwise Authentik keeps its letter);
- Authentik 2025.12 and newer stores the address in `meta_icon`; older versions get it through
  `set_icon_url`. Vault-X chooses by itself. The token needs the permission to change applications (it
  already has that for *Change in Authentik*);
- in the audit log: `sso_beheer.authentik_icons` (which apps) or `sso_beheer.authentik` (per app).

**Recognizing SSO plugins**: an OIDC provider with the redirect URI of an SSO plugin (e.g.
`/authentik-sso/callback.php` of the OPNsense button) means that plugin is installed on that device.
The overview and the *SSO plugins* tab show such devices that are not in the list yet; *Register*
adds them as "already installed": Vault-X installs nothing, checks the login page and the button
right away, and shows the version as unknown until you roll out yourself.

## Per app

Per app you see:

| Column | Where it comes from |
|-------|------------------------|
| **SSO method** | The SSO migration: local, OIDC/SAML, LDAP or forward auth, with a warning on double login (forward auth and native SSO). |
| **Authentik app** | The slug of the application in Authentik, with a link to Authentik. If Vault-X created the provider itself (auto-login), it is already filled in; otherwise you enter it (e.g. `proxmoxve`, `pbsoidc`). |
| **Autofill account** | The vault item that Vault-X Invuller fills in on that app. Mainly for apps without SSO, such as NPM. |
| **Emergency login** | The break-glass account of the SSO migration (local account in the app), and whether it was tested. |
| **SSO plugin** | Rolled-out SSO plugins (e.g. the Authentik button on OPNsense), see [sso-plugins.md](sso-plugins.md). |

At the top Vault-X counts apps without SSO and without autofill account, and apps with SSO but
without emergency login.

## Autofill account (Vault-X Invuller)

Click **Set up** on an app and choose a login item from your vault. Items that already match the
address of the app are at the top. From Vault-X Invuller 0.4.0, on the hosts of that app (domains
from NPM and the URL in the catalog):

- if several items match, the Invuller fills in the chosen item (the choice in Vault-X wins over a
  choice you made earlier in the extension);
- if no item matches by address (e.g. the item has the IP address and you browse via the domain
  name), the Invuller fills in the chosen item anyway.

The item's rules still apply: `vx:invullen = nee` and "ask again" never fill in by themselves.
Nothing changes in the app itself.

The autofill account is per user, because the item is in your own vault. Vault-X only stores the id
of the item; name, username and password stay encrypted and this page only shows them when your web
vault is open. The Invuller fetches `GET /api/vaultx/autofill-accounts` (only hosts and ids) on
every sync. An item in the trash drops out; the overview then shows *vault item gone*.

## Emergency login

If an app has no emergency login yet, choose under **Set up** an existing vault item with the local
account (e.g. `breakglass@pve`), or create a new break-glass account on **SSO migration**. Confirm
there too that you can get in with it; only then is it *tested*.

## Plugin

`sso-beheer` depends on `sso-migratie` (which uses NPM and Authentik). When the plugin is off, the
page disappears, the routes return 404 and the Invuller gets an empty list (it then fills in by
address only again). The data is kept.

API (session in Vault-X):

- `GET /api/v1/sso-beheer[?organization_id=]` (with `authentik_apps` per app and `detected_plugins`)
- `POST /api/v1/sso-beheer/check` (instance admin)
- `POST /api/v1/sso-beheer/authentik/{slug}/preview` and `PUT /api/v1/sso-beheer/authentik/{slug}`
  `{launch_url, redirect_uris, external_host, groups}` (instance admin; empty field = do not change)
- `PUT /api/v1/organizations/{org}/applications/{app}/sso-beheer` `{authentik_slug, notes}` (organization admin)
- `PUT /api/v1/organizations/{org}/applications/{app}/sso-beheer/autofill` `{cipher_id}` (empty = clear)
