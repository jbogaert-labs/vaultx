# SSO migration: the homelab to Authentik

Goal: as few local accounts as possible. Authentik stays the only user directory; apps sign in via
OpenID Connect, via LDAP (Authentik's LDAP outpost, see [ldap-outpost.md](ldap-outpost.md)) or via
forward auth in NPM. Per app one local **break-glass account** remains, for when Authentik does not
work.

The page is in the menu under **SSO migration** (organization admins only).

## Per app

| Column | Meaning |
| --- | --- |
| Now | How the app signs in today: `local`, `OIDC`, `LDAP` or `forward auth`. Vault-X derives this from the catalog, the NPM host and what Vault-X itself created in Authentik. |
| Target | The recommended method, or what you chose yourself (including `keep local`). |
| Break-glass | `missing`, `not tested`, `tested` or `vault item gone`. |
| Status | `local`, `SSO active` or `local disabled`. |

Recommended methods:

| App | Method | Note |
| --- | --- | --- |
| Proxmox VE, Proxmox Backup Server | OIDC | OpenID Connect realm; the redirect URI is the base URL of the app |
| OPNsense | LDAP | always last |
| TrueNAS | LDAP | roles via group privileges |
| Nginx Proxy Manager, Uptime Kuma, LabStrike | forward auth | via NPM |
| LabBeacon, LookForge | OIDC | |
| Home Assistant | OIDC | via the custom integration `sso_login` ([SSO plugin](sso-plugins.md#home-assistant-rollout-via-clusterforge)); only via the domain, local login stays |
| other apps with OIDC (Grafana, Gitea, Nextcloud, Immich, BookStack, ...) | OIDC | |
| apps with LDAP but without OIDC (Jellyfin, Zabbix, pfSense, DokuWiki, ...) | LDAP | via the LDAP outpost |
| apps without their own login or with a proxy header (Prometheus, Sonarr, Frigate, ...) | forward auth | |
| apps that only know SAML | forward auth | SAML is listed as a note; Vault-X creates no SAML provider |
| Plex, Overseerr, Keycloak | keep local | sign in with an account outside your homelab |
| other apps | forward auth | works for every app behind NPM |
| Authentik, Vault-X | keep local | Vault-X has its own step |

## Forward auth is not OIDC

If Authentik already sits in front of the proxy host (forward auth) of an app that knows OIDC or
LDAP itself (e.g. LabBeacon), that app is **not converted yet**: forward auth protects access, but
the app itself still signs in locally. The page then simply offers *Convert to OIDC* and then *Show
settings*. Forward auth stays; remove it on the NPM page if you only want OIDC. LabBeacon: *Security
> authentik*, callback `/api/auth/oidc/callback`.

## Proxmox cluster

If the nodes of one Proxmox VE cluster are separate apps in the catalog (e.g. `pve1`, `pve2`,
`pve-3` under the same domain, or IP addresses in the same /24), the page shows them as one app: the
first node carries the row, the others are below it (*cluster · 3 nodes*). You set up one OIDC realm
and one `breakglass@pve`, because realms and users apply to the whole cluster. The OIDC provider in
Authentik gets the redirect URI of every node. Vault-X does not talk to Proxmox itself: the grouping
is a guess on name and address. Proxmox Backup Server never belongs to it.

## Stale apps

If none of an app's proxy hosts is in NPM anymore (e.g. Plex or Tautulli that you cleaned up), it
is **stale**: the page hides it by default, it does not count in the figures and does not hold up
OPNsense. *Show stale apps* shows them again, with the date they disappeared from NPM. If it is
really gone, delete it from the catalog. If the host comes back in NPM, the app is simply active
again after the next read. Apps you put in the catalog by hand (without NPM host) never become
stale.

## Cleaning up in Authentik

At the bottom of the page instance admins see the **Clean up in Authentik** card: what can probably
go in Authentik, with a link to the object in the admin interface. Vault-X only reads; you delete in
Authentik itself.

| Why | When |
|---|---|
| *no longer in NPM* | a host of the application (address, external host, redirect URI or ACS URL) was a proxy host in NPM and is gone there, and no host of that app is in NPM anymore (not under a wildcard either). Apps that were never behind NPM are not listed. |
| *no sign-in in 90 days* | Authentik has no `authorize_application` event for the app in 90 days (or never, within what Authentik keeps). Only for OIDC, SAML and forward auth: an LDAP bind does not produce that event. If Authentik keeps events shorter than 90 days (*System > Settings > Event retention*), the card says so. |
| *provider without application* | a provider not attached to any application (backchannel providers not counted). |

Never in the list: the application and provider you sign in to Vault-X with (the slug from
`VAULTX_OIDC_ISSUER`) and what Authentik brings itself (name starts with *authentik*). Token
permissions: reading applications and providers (already needed for the rest), plus
`authentik_events.view_event` for the sign-ins and `authentik_core.view_provider` for the
providers without application. If one is missing, the card shows a warning and only that part is
left out. API: `GET /api/v1/sso-migration/opruimen`.

## SSO inventory

At the top of the page is the **SSO inventory**: how many apps go to OIDC, the LDAP outpost,
forward auth or "keep local", and how many of those are still to do. *Show all apps* gives per app
what it supports (OIDC, SAML, LDAP, proxy header, no login) and why Vault-X recommends that target
method. *Download CSV* gives the same as a file (semicolons, opens in Excel and LibreOffice).

Vault-X knows about 100 common self-hosted apps (`backend/app/services/sso_capabilities.py`) and
recognizes them by the type from NPM, the name or the domain. An app Vault-X does not know gets
forward auth. Put `# vaultx.type = <app>` (e.g. `jellyfin`) in the *Advanced* field of the proxy
host in NPM if Vault-X recognizes it wrongly, or choose a target yourself. Apps with a mobile app or
API clients (Home Assistant, Jellyfin, Nextcloud, Sonarr, ...) get a warning: forward auth blocks
those clients.

If the catalog is empty, first connect NPM (the block *Fill catalog from Nginx Proxy Manager*):
every proxy host then automatically becomes an app in this inventory.

## Steps

1. **Break-glass account.** Unlock your vault (My vault), open the app on the migration page and
   click *Create password and store in the vault*. The browser creates a 28-character password and
   stores it as item `Break-glass: <app>` in your vault, with the custom field `vx:invullen = nee`
   (so Vault-X Invuller does not fill it in by itself). The server only gets the id of the item.
   Create the account with that password in the app (the page says where), sign in with it and
   click *I am in with this account*.
2. **Dry run and convert.** *Dry run* shows what Vault-X would do in Authentik (and for forward auth
   in NPM), and what stands in the way. Nothing changes. *Convert* then does it for real:
   - OIDC: an OAuth2/OpenID provider and application in Authentik (as *Automatic sign-in*). *Show
     settings* gives issuer, client ID and secret to fill in in the app.
   - forward auth: Authentik in front of the proxy host in NPM, with check and automatic rollback
     (as *Protect with Authentik*).
   - LDAP: only possible once the organization's LDAP outpost is set up and tested (card at the top
     of the page, see [ldap-outpost.md](ldap-outpost.md)). Converting then marks the app as *SSO
     active*; the settings for the app are under *Show LDAP settings*.
3. **In the app itself.** The page shows the steps per app (e.g. the realm in Proxmox).
4. **Disable local.** Disable the regular local accounts in the app and mark *Local disabled*. The
   break-glass account stays.

## Rolling back

*Roll back SSO…* (step 3 of the app) first shows what Vault-X removes; *Roll back* does it:

- OIDC: the provider and application in Authentik are removed (signing in via Authentik stops
  right away).
- forward auth: the Authentik config of the proxy host in NPM is removed, with check and rollback as
  for every NPM change. This does not need Authentik.
- LDAP: nothing in Authentik (the outpost is shared); turn off the LDAP server in the app itself.

After that the app is *local* again; the break-glass account and the vault item stay. If local
login in the app is off (*Local disabled*), Vault-X refuses: turn it back on first. Converting again
works fine afterwards. If Authentik is down, see
[runbook-authentik-plat.md](runbook-authentik-plat.md).

## Hard rules (also enforced on the server)

- Never convert or disable local login without a working break-glass account: the vault item must
  exist (not in the trash) and you must have confirmed that it works.
- OPNsense only once every other app that needs converting has been converted (or is set to
  `keep local`).
- Forward auth is refused on the domain through which Vault-X itself talks to the NPM API: point the
  NPM connection at the LAN address (port 81) first.
- SSH keys are outside this migration.

Every step is in the audit log (`sso_migration.*`).

## Authentik token

The same token as for *Protect with Authentik* and *Automatic sign-in*. You set it in Vault-X
itself: *Integrations* > *Authentik API* ([integraties.md](integraties.md)), or as a fallback with
`VAULTX_AUTHENTIK_API_TOKEN` (permissions in [npm.md](npm.md#6-creating-the-authentik-side-automatically)
and [autologin.md](autologin.md)). Without a token you can already prepare break-glass accounts.

## Double login

If an app signs in via Authentik itself (OIDC, SAML or LDAP, converted via Vault-X, with an
automatic sign-in, or set to *SSO active* by you) and its proxy host still has forward auth in NPM,
you sign in twice (as with Zabbix with SAML). The migration page then shows the badge *double
login* and, in the app, the hosts where forward auth is still on. Remove it in NPM; the app's own
sign-in keeps going through Authentik.
