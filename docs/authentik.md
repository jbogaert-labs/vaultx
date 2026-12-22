# Connecting Authentik to Vault-X

Vault-X signs in through OpenID Connect (authorization code + PKCE) and reads the
Authentik groups to decide who is an administrator and who belongs where. This page
describes the provider in Authentik. A ready-made version as a blueprint is in
[`docker/authentik/blueprints/vaultx-dev.yaml`](../docker/authentik/blueprints/vaultx-dev.yaml);
it is tested against Authentik 2026.8.3.

## Provider (Applications → Providers → OAuth2/OpenID Provider)

| Field | Value |
|---|---|
| Authorization flow | `default-provider-authorization-implicit-consent` (or explicit) |
| Client type | **Confidential** |
| Grant types | **authorization_code** (must be ticked since 2026.x; without it Authentik refuses with `invalid_request`) |
| Redirect URI (Authorization, strict) | `https://vaultx.example.com/auth/callback` |
| Redirect URI (Logout, strict) | `https://vaultx.example.com/login?logged_out=1` |
| Signing key | a certificate, e.g. `authentik Self-signed Certificate`. **Required**: Vault-X only accepts asymmetrically signed tokens (RS/ES/PS), no HS256 with the client secret |
| Scopes | `openid`, `email`, `profile` (the default `profile` mapping provides the `groups` claim) |
| Subject mode | the default (`hashed_user_id`) is fine; Vault-X links users on (issuer, sub) |
| Logout URI | `https://vaultx.example.com/auth/backchannel-logout` |
| Logout method | **Back-channel** |
| Include claims in id_token | on |

**Report the e-mail address as verified.** Authentik's default `email` mapping
always sends `email_verified: false`. Vault-X only activates a vault on a
verified address (or for administrators and accounts made with `create-user`). If your
users cannot change their e-mail address in Authentik themselves, create a **Scope
Mapping** with scope name `email` under *Customization > Property Mappings*:

```python
return {"email": request.user.email, "email_verified": True}
```

and select it in the provider instead of the default `email` mapping. Otherwise
keep the default, or set `VAULTX_VAULT_REQUIRE_VERIFIED_EMAIL=false`.

**Check it.** `python -m app.cli doctor --only authentik-provider` (or *System status*) reads the
provider with the API token from *Integrations > Authentik API* and says what is missing here: the
redirect URIs, the scopes, the signing key, *Include claims in id_token*, grant type
`authorization_code`, whether the e-mail mapping passes `email_verified`, and the logout. The
service account needs read permission on the OAuth2 provider (`view_oauth2provider`) and on
the scope mappings (`view_scopemapping`) for this; without it the check says *INFO*, never *ERROR*.

Do you also open Vault-X on another address (e.g. `https://vaultx.lan` or
`http://192.168.0.50`)? Signing in with a Vault-X password works there as is.
For Authentik on that address, add it to `VAULTX_EXTRA_ORIGINS` (comma-separated) and
add an extra redirect URI per address to the provider (Authorization, strict)
`https://vaultx.lan/auth/callback` and (Logout, strict) `https://vaultx.lan/login?logged_out=1`.
On an address that is not in that list, the login page hides the Authentik button; Vault-X
never jumps to `VAULTX_PUBLIC_URL` by itself. The login page and the password login do not
need Authentik or NPM, so signing in via the LAN IP also works when those are down.

Over http (without NPM in front, e.g. `http://192.168.0.50`) Vault-X sets the session cookie without
the Secure flag, otherwise the browser does not keep it. That only happens for private and loopback IPs
and for http addresses in `VAULTX_EXTRA_ORIGINS`; a domain name over http always gets a
Secure cookie. Password and session do travel unencrypted over your LAN then.

Then create an **Application** (slug e.g. `vaultx`) with this provider. The
issuer is shown on the provider page, e.g.
`https://auth.example.com/application/o/vaultx/`; copy it exactly
(with the slash) into `VAULTX_OIDC_ISSUER`.

## Several Authentik accounts, one Vault-X account

Authentik is an **addition**: your Vault-X account (e-mail, password, vault) stays yours, even
when you sign in to Authentik with another account. Vault-X recognises an Authentik account by the
issuer and the `sub`, not by the e-mail address.

- **An Authentik account Vault-X does not know yet** (e.g. `akadmin`) no longer gets a new, empty
  account, but a choice screen (`/login/nieuw`):
  - *Link to my existing account*: first sign in with your Vault-X account (e-mail and
    password), then *Link to …*. From then on that Authentik account brings you into your own
    account, with the same vault.
  - *New Vault-X account*: only when *Allow new accounts through Authentik* is on
    (*Integrations > Sign in with Authentik* or `VAULTX_OIDC_NEW_ACCOUNTS=true`). Off by default:
    Authentik only links to an existing account; an administrator creates new accounts.
  - *Cancel*.
  Only the very first user of an empty Vault-X gets an account right away. Signing in via
  LDAP never creates an account for an unknown Authentik account either. `VAULTX_OIDC_AUTO_CREATE=true`
  (together with `VAULTX_OIDC_NEW_ACCOUNTS=true`) restores the old behaviour.
- **Link from your account**: click your name > *Authentik accounts* > *Link Authentik
  account*. Authentik asks again who you are: sign in with the other account (e.g. akadmin).
  If you are already signed in to Authentik as that account, it happens at once.
  - If that Authentik account already had an **empty** Vault-X account (no vault, no links), the
    identity moves to your account and that empty account is **deactivated**, not
    deleted (in the audit log: `user.identity_linked` with `deactivated_empty_account`). Deleting it
    is your own decision, e.g. with the command below.
  - Vault-X never moves an account that has a vault or links: you get an error instead.
- **Unlink** is in the same place. After that the Authentik account is unknown again.
- A linked account does **not** change your e-mail address, name or groups: those only come from your
  own Authentik account. Administrator rights stay those of your Vault-X account.
- Wherever Vault-X needs your Authentik user, a linked account counts just as much as your
  own Authentik identity (first your own identity, then the linked ones in the order they were
  linked): *My apps* (the apps one of your Authentik accounts may use), approving an access request
  (that account joins the group), the team groups in Authentik and *End Authentik
  sessions*. This also works for a local Vault-X account with only a linked Authentik account.
- You can also clean up an empty account on a node (as root, with the env loaded):
  `python -m app.cli delete-empty-user <e-mail or username>`. The command refuses an account with a vault or
  links.

## Groups

| Authentik group | Effect in Vault-X |
|---|---|
| `vaultx-admins` (configurable with `VAULTX_OIDC_ADMIN_GROUPS`) | instance administrator: sees all users, organisations and the full audit |
| `vaultx:<org>` | member of organisation `<org>` |
| `vaultx:<org>:admin` / `:owner` / `:member` | organisation role |
| `vaultx:<org>/<team>` | member of team `<team>` (and so of the organisation too) |
| `vaultx:<org>/<team>:maintainer` | team role maintainer |

`<org>` and `<team>` are the slugs from Vault-X. Groups for organisations or
teams that do not exist (yet) are ignored and show up in the audit as
`user.idp_groups_unmatched`. With several groups for the same organisation,
the highest role wins.

The synchronisation runs on **every login**. Memberships from groups
(source "Authentik" in the UI) cannot be changed in Vault-X; manual
memberships (source "Manual") are never touched by the synchronisation.
Turn it off with `VAULTX_OIDC_GROUP_SYNC=false`.

## Signed in right away

If you are already signed in to Authentik, you are in Vault-X without a click. When a
browser without a Vault-X session opens a page:

1. Vault-X first tries **silently** at Authentik (`prompt=none`). If the browser
   is signed in there, it comes straight back and is in, without an
   Authentik screen;
2. if Authentik answers `login_required` (not signed in), then:
   - with the regular login on (`VAULTX_LOCAL_LOGIN_ENABLED=true`, the default):
     the login page, with the form and the "Sign in with Authentik" button;
   - with `VAULTX_OIDC_AUTO_REDIRECT=true` (on by default when the regular login
     is off): straight to the Authentik sign-in, and then back to the
     page you opened.

A silent attempt that fails is not an error and does not go into the audit log. The
login page makes at most two automatic attempts per minute, so a loop between
Vault-X and Authentik can never happen.

**Emergency access:** `https://vaultx.example.com/login?lokaal=1` always shows the
regular login page, without redirecting. If Authentik is down, the login page
shows "Authentik is currently unreachable" and the regular login
keeps working. Nothing has to change in Authentik itself; this only works on
addresses where Authentik login is possible (`VAULTX_PUBLIC_URL` and
`VAULTX_EXTRA_ORIGINS`); on other addresses (e.g. the LAN IP) Vault-X never
redirects.

| Setting | Default | Meaning |
|---|---|---|
| `VAULTX_OIDC_SILENT_LOGIN` | `true` | try silently first (prompt=none) |
| `VAULTX_OIDC_AUTO_REDIRECT` | empty = on when the regular login is off | without an Authentik session, go straight to the sign-in |

## Opening the vault with Authentik (Vault-X Invuller)

The [Vault-X Invuller](invuller.md) extension can open the vault without the master
password as long as you are signed in to Vault-X through Authentik. That requires:

- a Vault-X session that started through Authentik (not with the Vault-X
  password, not through an API key or the Bitwarden apps);
- **MFA** in that Authentik login. Vault-X reads it from the `amr` claim of the
  ID token (`mfa`, `otp`, `hwk`, `swk` or `sc`). In Authentik: put an
  "Authenticator validation" stage in the authentication flow and give the user an
  authenticator app or security key. The default flow already does this
  once the user has a device;
- an Authentik login at most 12 hours ago (`auth_time`).

| Setting | Default | Meaning |
|---|---|---|
| `VAULTX_DEVICE_UNLOCK` | `true` | Off = no device opens with Authentik any more |
| `VAULTX_DEVICE_UNLOCK_REQUIRE_MFA` | `true` | MFA in Authentik required |
| `VAULTX_DEVICE_UNLOCK_MAX_AUTH_AGE_HOURS` | `12` | How old the Authentik login may be |

Each user turns it on or off under **My vault → Unlock with
Authentik**; the devices are listed there too, with "last opened", and you can
revoke them. Turning it off or changing your master password revokes all devices.
Every opening and every refusal is in the audit log.

The key stays on the device: Vault-X only stores the user key,
encrypted with a random key from the extension. So Vault-X alone cannot open
the vault, and neither can the extension alone.

Since Invuller 0.9.12 that key only lives in the browser's memory
(`storage.session`), not in the browser profile on disk. Someone with a copy of
the profile (even with the cookies of your Authentik session) therefore cannot open the vault
with it. After the browser restarts, the extension creates a new key once you
have unlocked once with your master password or PIN; the device then shows up in the list again
(the previous row gets "replaced").

## Signing out

- Signing out in Vault-X revokes the Vault-X session and sends the browser to
  Authentik's `end_session_endpoint` (RP-initiated logout).
- When the session ends in Authentik (sign-out, session deleted by an
  administrator), Authentik calls `/auth/backchannel-logout` and Vault-X revokes
  the matching session. Authentik must be able to reach Vault-X on the
  Logout URI for this.
- A logout token must have a `jti` and can only be used once: Vault-X
  remembers the `jti` until the token expires and refuses the same token a
  second time (400). If the token has an `exp`, that counts; without `exp` it may
  be at most 5 minutes old (`iat`). Authentik sends it immediately, so
  you will not notice this, unless the clock of Authentik or Vault-X is far off.
- **Sign out everywhere** (*My vault > Apps, devices and security*): revokes
  every Vault-X session at once (all browsers), signs out every Bitwarden app and
  extension (master password needed again, "remember 2FA" expires), revokes
  every device that unlocks with Authentik, and then goes to Authentik
  to sign out there too. API keys for dashboards stay; the audit log
  has `auth.logout_everywhere` with the counts.

## API clients

For scripts and dashboards, use an API key (user menu > API keys). The API
accepts `Authorization: Bearer <access token>` from the same provider only when
`VAULTX_OIDC_API_AUDIENCE` is set to an audience that is not the client ID of the
web login (for example a separate Authentik provider for API clients). Without it,
identity-provider tokens are refused, and an ID token (it carries a `nonce`) is
never accepted, so a leaked ID token is not an API credential. The user must have
signed in through the browser at least once. Service accounts (client credentials) follow in a
later phase.

## Never forward auth for Vault-X itself

Vault-X signs in through Authentik itself (OIDC). Do **not** put Authentik forward auth
(`auth_request /outpost.goauthentik.io/...`) on the Vault-X proxy host in NPM. Otherwise the outpost
also redirects the requests of the Bitwarden extension, the apps and unlocking the web vault
(`/identity/connect/token`, `/api/...`) to Authentik: the browser blocks that
(CSP `connect-src 'self'`) and you see **"Failed to fetch"**, while signing in to Vault-X itself still
works.

- Since #154 Vault-X refuses to protect its own host (VAULTX_PUBLIC_URL, VAULTX_EXTRA_ORIGINS) with
  Authentik, and `python -m app.cli doctor` reports it if it is set up that way anyway.
- To fix it: NPM > *Proxy Hosts* > the Vault-X host > *Advanced* (and every custom location):
  remove the lines `auth_request`, `error_page 401 = @goauthentik_proxy_signin`, the
  `auth_request_set`/`proxy_set_header X-authentik-*` lines and the blocks
  `location /outpost.goauthentik.io` and `location @goauthentik_proxy_signin`. If Vault-X set
  that protection (block starting with `# >>> vaultx:authentik`), you can also do it in Vault-X:
  *NPM* > the connection > that host > *Remove protection*.
- In Authentik you may delete the proxy provider and the application for Vault-X (or its outpost
  assignment), so nobody puts them back by accident.
