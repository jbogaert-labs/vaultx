# Access: who can get in where

*Access* in the menu shows a matrix of users and apps per organisation, and per app the
"doors" with who may go through them. Vault-X only reads from Authentik and NPM; nothing changes.

At the top is the page's table of contents (*On this page*), and every card has its own address to
bookmark or pass on. The page jumps to that card, even when it only appears after loading:

| Address | Card |
|---|---|
| `/toegang#tweede-factor` | [Who has no second factor?](#who-has-no-second-factor) |
| `/toegang#tweede-factor-per-app` | [Which apps do not ask for a second factor?](#which-apps-do-not-ask-for-a-second-factor) |
| `/toegang#lang-niet-aangemeld` | [Who has not signed in for a long time?](#who-has-not-signed-in-for-a-long-time) |
| `/toegang#herstellink` | [Recovery link for a user](#recovery-link-for-a-user) |
| `/toegang#sessies` | [Who is signed in to Authentik?](#who-is-signed-in-to-authentik) |
| `/toegang#tokens` | [Tokens that never expire](#tokens-that-never-expire) |
| `/toegang#reputatie` | [Failed sign-ins in Authentik](#failed-sign-ins-in-authentik) |
| `/toegang#aanvragen` | [Access requests](#requesting-access-and-temporary-access) (the notice on the dashboard and in ntfy links here) |
| `/toegang#gebruikers-en-apps` | the matrix of users and apps |
| `/toegang#per-app` | per app the doors and who may go through them |

You only see the first seven as an instance administrator.

## Doors

| Door | Where Vault-X sees it | Who may go through |
|---|---|---|
| Authentik in front of NPM | proxy host with `auth_request /outpost.goauthentik.io/...` | the Authentik application of the provider on that domain, or of a domain-level provider through its cookie domain |
| Sign in through Authentik (OIDC) | automatic login or SSO migration | the Authentik application Vault-X created |
| LDAP through Authentik | app on LDAP in the SSO migration | the application of the LDAP outpost |
| NPM access list | proxy host with an access list | IP or basic auth rules in NPM, outside Authentik |
| No Authentik | proxy host without either | everyone who knows the address; only the app's login decides |

## How Vault-X works out "who"

The way Authentik does it:

- no bindings on the application = everyone with an Authentik account;
- a group binding also counts the members of subgroups;
- *Policy engine mode* "all": you must satisfy every binding, otherwise one;
- a binding with *negate* is inverted;
- Vault-X cannot evaluate a policy (expression, reputation, ...): the matrix then shows `?`;
- service accounts (such as the LDAP outpost's bind account) do not count.

In the matrix: `✓` = may get in through Authentik, `open` = reachable without Authentik, `?` = depends
on a policy, `·` = no access.

## What you do with it

- An app on *without Authentik* or *partly without Authentik*: protect the proxy host (catalogue >
  *Protect with Authentik*) or convert it on the *SSO migration* page.
- Someone who should no longer get in anywhere: remove them from the group in Authentik.

Only instance and organisation administrators see the page. If Authentik is down, it only shows
what NPM knows.

## Who has no second factor?

Instance administrators see the card **Second factor in Authentik** at the top: the active
Authentik users without a second factor, administrators (superusers) first, with a link to the
user in Authentik. Nothing changes.

- Counts as a second factor: a confirmed device for TOTP, WebAuthn (also passkeys), Duo, SMS or e-mail.
- Does not count: only recovery codes, a device whose enrolment was not finished, and
  device trust (Google Device Trust). The card says why per person.
- Service accounts (also those of an outpost) are not listed; disabled users are not either.
- Requiring a second factor is done in Authentik: in the MFA stage (*Authenticator Validation*) of the
  authentication flow set *Not configured action* to *Force the user to configure an authenticator*.

Permissions of the Vault-X service account (an administrator's token may do everything):

```
authentik_core.view_user
authentik_stages_authenticator_totp.view_totpdevice
authentik_stages_authenticator_webauthn.view_webauthndevice
authentik_stages_authenticator_duo.view_duodevice
authentik_stages_authenticator_sms.view_smsdevice
authentik_stages_authenticator_email.view_emaildevice
authentik_stages_authenticator_static.view_staticdevice
```

Without those permissions Authentik silently leaves devices out of the list, and everyone would seem to have no
second factor. So Vault-X first checks which lists the token may read and then shows no list,
but the missing permissions. API: `GET /api/v1/authentik-mfa` (instance administrators only).

## Which apps do not ask for a second factor?

The card **Second factor per app** says per application in Authentik whether whoever signs in must give a second
factor. Apps where a password is enough are at the top. Read-only; nothing changes.

| Outcome | Meaning |
|---|---|
| none | The flow has no MFA stage: a password is enough. |
| optional | The MFA stage skips whoever has no device (*Not configured action* = *Continue*): only whoever has a device in Authentik must use it. Whoever has none is on the card *Second factor in Authentik*. |
| a policy decides | Required, but a policy, group or user is bound to the MFA stage: it only runs when that policy passes. |
| required | No access without a second factor (*Deny* or *Force the user to configure an authenticator*). |
| required, on every access | The app's authorization flow has a required MFA stage: it runs on every access, even with a session. |
| unknown | The provider's flow does not exist (any more) or cannot be read. |

This is how Authentik picks the flow, and how Vault-X calculates:

- **Web apps** (OIDC, SAML, proxy/forward auth, remote desktop): whoever is not signed in yet goes through the
  provider's authentication flow or, if it has none, the brand's (usually
  `default-authentication-flow`; the card shows it at the top). **One Authentik session counts for all
  apps**: whoever is already signed in skips the app's authentication flow. So a stricter authentication flow on one app
  does not help as long as another authentication flow in use asks for less; the card then calculates with the weakest
  and says so. If an app has its own authentication flow that asks for less than the brand's, there is
  a warning at the top.
- **Stricter per app** does work with an MFA stage in that app's authorization flow: it runs on every
  access (*required, on every access*).
- **LDAP and RADIUS** bind through their bind flow every time, separate from sessions. The card also says when the MFA stage
  cannot work there: only a code after the password (TOTP, recovery code) or a Duo push can work over
  LDAP, and codes only work with *MFA support* on in the provider (see [ldap-outpost.md](ldap-outpost.md)).
- Apps without a provider (just a link) and providers that only synchronise (SCIM) do not count.
- What the card does not see: sources (e.g. sign in with Google) and recovery or enrolment flows with a
  login stage also create a session; policy on an app itself (who may get in) does not change anything about the second factor.

Permissions of the Vault-X service account (an administrator's token may do everything):

```
authentik_core.view_provider
authentik_flows.view_flow
authentik_flows.view_flowstagebinding
authentik_stages_authenticator_validate.view_authenticatorvalidatestage
authentik_policies.view_policybinding
authentik_providers_ldap.view_ldapprovider      (only with LDAP providers)
authentik_providers_radius.view_radiusprovider  (only with RADIUS providers)
```

Without one of the first five the card shows no list, but the missing permissions: without
MFA stages or policies an app would look stronger or weaker than it is. Without the last two the
list stays, with a remark on those apps. API: `GET /api/v1/authentik-mfa/apps` (instance administrators only).

## Who has not signed in for a long time?

The card **Not signed in to Authentik for a long time** shows the active Authentik users who have not signed in for 90 days or
longer, or never: administrators (superusers) first, then those who never signed in, then
the oldest sign-in. Read-only; nothing changes. That way you find accounts of people who left,
or an administrator account nobody uses any more.

- *Last signed in* is the user's *Last login* field in Authentik.
- *Vault-X account*: the account in Vault-X that belongs to this Authentik user, through its own identity
  or a linked one (*Authentik accounts* in the user menu), as with signing out in Authentik. Never by
  e-mail address: that is not unique. A deactivated Vault-X account is shown with *deactivated*.
- Service accounts (also those of an outpost) and disabled users are not listed.
- The *authentik Default Admin* (`akadmin`) is listed with a remark: that is the built-in administrator,
  often deliberately unused as emergency access. Do not delete it.
- Disabling or deleting someone is done in Authentik (*Open in Authentik*). In Vault-X you deactivate
  an account under *Users*, with signing out in Authentik right away if you want (see
  [Also sign out in Authentik when deactivating](#also-sign-out-in-authentik-when-deactivating)).

Permission of the Vault-X service account: `authentik_core.view_user` (already in the **VaultX** role). API:
`GET /api/v1/authentik-inactive` (instance administrators only).

## Recovery link for a user

Has someone lost their password or their second factor (phone lost, new device)? Instance administrators
see the card **Recovery link for a user**: search for the user (username, name or e-mail address;
only active accounts, no service accounts) and click **Create recovery link**. That is the same as *Create
recovery link* in Authentik itself: a one-time link to the recovery flow, where that person sets a new
password or a new device.

- **Vault-X shows the link once**, with *Copy* and *Hide*. It never goes into the database, the
  audit log, a log or a notification. Only give it to that person, through a safe channel: whoever has the link
  sets the password and second factor of that account.
- The link works once. For how long is up to Authentik (*System* > *Settings* > *Default token
  duration*). A new link for the same user replaces the previous one.
- The audit log gets an `authentik.recovery_link` row with for whom (also when Authentik refuses, with the
  reason). If ntfy is on, Vault-X reports *that* a recovery link was created (priority 3, without a
  name), so a misused administrator account stands out.
- If Vault-X talks to Authentik on an internal address (*Integrations* > *Authentik API*), Authentik builds
  the link with that address. Vault-X then puts Authentik's public address in front (*Public URL of
  Authentik*, or the address of the OIDC issuer).

**Without a recovery flow Authentik makes no recovery link.** The card checks that beforehand: Authentik picks the
brand by the address Vault-X uses to talk to it, and if that brand has no recovery flow, the card says
so instead of showing the search field. Import a recovery flow in Authentik (e.g. the example *Recovery with
email verification*, or your own flow with a password and an MFA stage; the e-mail stage is not needed
for a link you pass on yourself) and choose it under *System* > *Brands* > the brand > *Default flows* >
*Recovery flow*.

Permissions of the Vault-X service account (an administrator's token may do everything):

```
authentik_core.view_user
authentik_core.reset_user_password
```

Without those permissions the card says which permission is missing. API: `GET /api/v1/authentik-recovery` (is there a
recovery flow?), `GET /api/v1/authentik-recovery/users?search=` and `POST
/api/v1/authentik-recovery/users/{pk}` (returns `username` and `link`, only in that answer; instance
administrators only).

## Who is signed in to Authentik?

Instance administrators also see the card **Sessions in Authentik**: per user the sessions Authentik
knows now, the most recently used first, with the device (browser and system), the IP address (with place and
network if Authentik has GeoIP), when it was last used and when it expires.

- **Sign out** ends one session in Authentik (click twice: the button asks *Sure?*).
  **Sign out all** does that for all sessions of that user, e.g. for a lost laptop.
- Whoever used the session must sign in to Authentik again. Apps behind forward auth follow at once
  (Authentik notifies its outposts), as do OIDC apps with back-channel logout, such as Vault-X itself
  if you set it up according to [authentik.md](authentik.md#signing-out): if you sign out your own session, you
  are signed out of Vault-X too. Other apps keep their own session until it expires: sign the person out
  there separately if needed. A vault stays encrypted either way.
- Every sign-out is in the audit log with the username and the number of sessions, without IP addresses.
  If *Sign out all* fails halfway (Authentik down), what was already signed out is in it too, as
  *not finished*.
- Sessions in Vault-X itself are not here: you revoke those under *Users* > the user > *Active
  sessions* (your own: *My vault* > *Apps, devices and security* > *Sign out everywhere*).

### Also sign out in Authentik when deactivating

*Users* > the user > **Deactivate…** first says what happens: the person can no longer sign in
to Vault-X, all sessions in Vault-X stop and the Bitwarden apps sign out; vault, notes and links
are kept. If the person signs in through Authentik, there is a checkbox **Also sign out everywhere in
Authentik**. Only if you tick it:

- Vault-X finds the Authentik users for the person's own identity and the linked ones
  (*Link Authentik accounts*), through the OIDC subject as with the groups (never by e-mail), and
  ends all their sessions. Apps behind Authentik then ask to sign in again.
- Vault-X always skips the **authentik Default Admin** (`akadmin`, or by that name), even if someone
  linked it to their account: that is Authentik's safety net. The dialog says it was skipped.
- The Authentik account itself stays active. If you want the person to be unable to sign in to the apps
  behind Authentik too, deactivate the user in Authentik as well (*Directory* > *Users*).
- If signing out fails (Authentik down, or the token lacks a permission), the user is still
  deactivated and the page says what went wrong, with **Sign out in Authentik again**.
- The audit log has a *Sign out all sessions in Authentik* per Authentik user, with the
  Vault-X user. Token permissions: the same as below.

Permissions of the Vault-X service account (an administrator's token may do everything):

```
authentik_core.view_authenticatedsession
authentik_core.delete_authenticatedsession
authentik_core.view_user
```

Without the read permission Authentik gives no error, but silently only the token's own sessions (a
service account has none). If Vault-X only sees sessions of the token itself, or none, the card shows a
remark with that permission instead of *Nobody is signed in*: Vault-X cannot see whether nobody else really
is signed in. If Authentik returns a 403 (older versions, or without `authentik_core.view_user`),
the card shows the missing permissions. A superuser's token sees everything.
Without the delete permission *Sign out* says which permission is missing. API: `GET /api/v1/authentik-sessions`,
`DELETE /api/v1/authentik-sessions/{uuid}` and `POST /api/v1/authentik-sessions/users/{pk}/logout` (instance
administrators only).

## Tokens that never expire

Instance administrators also see the card **Tokens that never expire**: the API tokens and app passwords in
Authentik without an expiry date (*Expiring* off) or that only expire in more than a year, with the owner
(also when disabled) and a link to that user in Authentik. Nothing changes, and Vault-X
never requests the keys.

- Tokens Authentik manages itself, such as every outpost's token, are not listed: they are meant to be like that.
  Expired tokens are not either, and neither are recovery or verification tokens of a flow.
- Vault-X's own Authentik token is listed if it never expires (badge *Vault-X service
  account*). The *Expiry overview* warns in time if that token does expire.
- Cleaning up is done in Authentik (*Directory* > *Tokens and App passwords*): turn *Expiring* on with a
  date (the token keeps working until then), or delete it if nobody uses it any more.
- Regular users can only create expiring tokens in Authentik by default. With the attribute
  `goauthentik.io/user/token-maximum-lifetime` (e.g. `days=90`) on a group you set a maximum in recent versions.

Permission of the Vault-X service account (an administrator's token may do everything):

```
authentik_core.view_token
```

Without that permission Authentik gives no error, but silently only the tokens of the token itself. If Vault-X
only sees those, the card shows a remark with the permission. API: `GET /api/v1/authentik-tokens`
(instance administrators only).

## Failed sign-ins in Authentik

Instance administrators also see the card **Failed sign-ins in Authentik**: Authentik's *reputation scores*,
per combination of username and IP address, the lowest first. That way you see who is trying to guess
on Authentik, and from where.

- Authentik lowers the score by 1 on every failed sign-in or unknown username (the name someone
  typed, even if it does not exist) and raises it by 1 on a successful one, within the
  tenant's limits (-5 to 5 by default). The card only shows scores below 0.
- Every IP address shows city, country and provider if Authentik has a GeoIP and ASN database.
- **Clear score** (click twice) removes that row, as in Authentik itself (*Customization* >
  *Policies* > *Reputation scores*): that combination starts at 0 again. Handy if you locked yourself out with
  a *Reputation Policy*. Every clear is in the audit log, with username, IP address and score.
- Blocking or asking for a captcha is done in Authentik with a *Reputation Policy* in the authentication flow; Vault-X
  only reads. Authentik cleans up old scores itself (setting `reputation.expiry`).

Permissions of the Vault-X service account (an administrator's token may do everything):

```
authentik_policies_reputation.view_reputation
authentik_policies_reputation.delete_reputation
```

Without the first the card says which permission is missing; without the second *Clear score* says so. API:
`GET /api/v1/authentik-reputation` and `DELETE /api/v1/authentik-reputation/{pk}` (instance
administrators only).

## My apps (for every user)

**My apps** in the menu is the start page per user. It uses the same
calculation as the access overview, but only shows your apps:

- **through Authentik**: Authentik lets you in (forward auth or OIDC), through a
  group, a subgroup, your own user, or because the app has no bindings;
- **Authentik password**: the app uses the LDAP outpost;
- **maybe**: a policy decides, or Authentik was unreachable;
- **own login**: no Authentik in front. Your password may then be in your
  vault (the browser links vault items; the server does not read your vault).

Apps where Authentik certainly does not let you in are not listed. A click opens the
app in a new tab.

From seven apps on, a **search box** filters the tiles while you type, on the name
and on the address of the app; the page says how many of your apps are shown.

With the plugin `apps-favorieten` (on by default) every tile has a **star**. The apps
you starred come first, under *Favorites*, and also first in **Go to** (`Ctrl+G`,
plugin `ga-naar`), which opens an app from any page. Favorites belong to your
account, so they are the same in every browser. Vault-X only keeps which apps you
marked: no clicks and no times. A favorite disappears with the app, and is hidden
while you are not a member of its organisation. Turning the plugin off hides the
stars and keeps what you chose.

Vault-X finds your Authentik user through the OIDC login (the `sub`, by default the
uid), never through your e-mail address. If you only sign in with a Vault-X password, you
only see apps everyone may open and apps with their own login.

API: `GET /api/v1/me/apps`. Favorites: `GET /api/v1/me/apps/favorites`
(`{"application_ids": [...]}`, oldest first), and `PUT` or `DELETE`
`/api/v1/me/apps/favorites/{application_id}` (both `204`, and both safe to repeat;
`404` for an app outside your organisations).

## Requesting access and temporary access

Under **My apps → Other apps** are the apps of your organisations where
Authentik does not let you in. With **Request access** (and optionally a reason)
you ask for it. One open request per app.

Administrators of the organisation see the requests on the dashboard and on
**Access → Access requests**:

- **Approve**: choose an Authentik group bound to the app (Vault-X
  only shows those) and a duration: without an end date, or 1, 7, 30 or 90 days.
  Vault-X puts your Authentik user into that group right away. Note: a group often gives
  access to more than that one app (check in the matrix above what else the
  group opens). You cannot approve someone who is no longer active in the organisation.
- **Deny**: nothing changes in Authentik.
- **Revoke**: Vault-X removes the user from the group now.

After the end date Vault-X removes the user from the group (checked every 10
minutes; with several nodes one node does it). If the user was already directly in
that group before the request, Vault-X never removes them. If removing from the
group fails (Authentik down), Vault-X tries again in the next round.

If an app has no group binding (everyone, or only a policy), you cannot open it
through a request: first bind a group in Authentik, or use
**Teams to Authentik** ([teams-authentik.md](teams-authentik.md)).

Vault-X links the requester to their Authentik user through the OIDC login,
never through e-mail. The Authentik token needs `authentik_core.view_user`,
`view_group`, `add_user_to_group` and `remove_user_from_group` for this (the same permissions
as Teams to Authentik; the permission to change a group is not enough to put someone in it).

Everything is in the audit log: `access_request.create`, `.approve`, `.deny`,
`.revoke` and `.expire`.

## Vault-X permissions in Authentik

All permissions Vault-X uses with its Authentik token are in one blueprint:
[`deploy/authentik/vaultx-rechten.yaml`](../deploy/authentik/vaultx-rechten.yaml). An administrator's
(superuser's) token may do everything and does not need this; a service account with only these permissions is
safer.

1. In Authentik as administrator: open `/if/admin/#/blueprints/instances` (*Blueprints*) > **Import** >
   *File upload* > `vaultx-rechten.yaml`. That creates four roles, the group `vaultx-serviceaccount` with
   the role **VaultX** and the service account `vaultx-serviceaccount` in that group.
2. *Directory* > *Tokens and App passwords* > **Create**: intent *API*, user `vaultx-serviceaccount`,
   with an expiry date of your choice (the *Expiry overview* warns in time). Copy the key.
3. In Vault-X: *Integrations* > *Authentik API* > the token > *Test connection* > *Save*.
4. If you use a recovery link, invitations or the LDAP outpost through Vault-X: add the role **VaultX
   herstellink**, **VaultX uitnodigen** or **VaultX LDAP-outpost** (*Directory* > *Groups* >
   `vaultx-serviceaccount` > *Roles*). Those roles give the token a lot of power (a recovery link for any
   account, including an administrator's; having new accounts created; or creating roles and users
   itself), so only if you use that feature. (The role names are Dutch: recovery link, invite.)

Importing again after a Vault-X update adds new permissions to the roles; the import leaves the group and the
service account as they are, including the roles you added. Authentik never removes permissions on an
import. If the token lacks a permission, the card or *System status* says which; with
*Teams to Authentik* the token can put people (itself included) into any group except a group with
superuser, so do not put a role with more permissions on a group nobody needs.

| Feature | Role | Permissions |
|---|---|---|
| Protect with Authentik and Publish app ([npm.md](npm.md#6-creating-the-authentik-side-automatically)) | VaultX | `authentik_providers_proxy.view_proxyprovider`, `authentik_providers_proxy.add_proxyprovider`, `authentik_providers_proxy.delete_proxyprovider`, `authentik_core.view_application`, `authentik_core.add_application`, `authentik_core.delete_application`, `authentik_core.view_group`, `authentik_policies.add_policybinding`, `authentik_outposts.view_outpost`, `authentik_outposts.change_outpost`, `authentik_flows.view_flow`; changing access also `authentik_policies.view_policybinding`, `authentik_policies.delete_policybinding` |
| Automatic login ([autologin.md](autologin.md)) and the `authentik-provider` check ([authentik.md](authentik.md)) | VaultX | `authentik_providers_oauth2.view_oauth2provider`, `authentik_providers_oauth2.add_oauth2provider`, `authentik_providers_oauth2.delete_oauth2provider`, `authentik_providers_oauth2.view_scopemapping`, `authentik_crypto.view_certificatekeypair` |
| Teams to Authentik ([teams-authentik.md](teams-authentik.md)) and requesting access (above) | VaultX | `authentik_core.view_user`, `authentik_core.view_group`, `authentik_core.add_group`, `authentik_core.add_user_to_group`, `authentik_core.remove_user_from_group` |
| SSO management: the real state and changes ([sso-beheer.md](sso-beheer.md)) | VaultX | `authentik_core.view_application`, `authentik_core.change_application`, `authentik_providers_oauth2.view_oauth2provider`, `authentik_providers_oauth2.change_oauth2provider`, `authentik_providers_proxy.view_proxyprovider`, `authentik_providers_proxy.change_proxyprovider`, `authentik_providers_saml.view_samlprovider`, `authentik_providers_ldap.view_ldapprovider`, `authentik_core.view_group`, `authentik_policies.view_policybinding`, `authentik_policies.add_policybinding`, `authentik_policies.delete_policybinding`, `authentik_outposts.view_outpost` |
| Access: matrix and doors (top) | VaultX | `authentik_core.view_application`, `authentik_core.view_group`, `authentik_core.view_user`, `authentik_policies.view_policybinding`, `authentik_providers_proxy.view_proxyprovider` |
| Access: second factor in Authentik | VaultX | `authentik_core.view_user`, `authentik_stages_authenticator_totp.view_totpdevice`, `authentik_stages_authenticator_webauthn.view_webauthndevice`, `authentik_stages_authenticator_duo.view_duodevice`, `authentik_stages_authenticator_sms.view_smsdevice`, `authentik_stages_authenticator_email.view_emaildevice`, `authentik_stages_authenticator_static.view_staticdevice` |
| Access: second factor per app | VaultX | `authentik_core.view_provider`, `authentik_flows.view_flow`, `authentik_flows.view_flowstagebinding`, `authentik_stages_authenticator_validate.view_authenticatorvalidatestage`, `authentik_policies.view_policybinding`, `authentik_providers_ldap.view_ldapprovider`, `authentik_providers_radius.view_radiusprovider` |
| Access: not signed in to Authentik for a long time | VaultX | `authentik_core.view_user` |
| Access: who is signed in, and signing out | VaultX | `authentik_core.view_authenticatedsession`, `authentik_core.delete_authenticatedsession`, `authentik_core.view_user` |
| Access: tokens that never expire | VaultX | `authentik_core.view_token` |
| Access: failed sign-ins per IP and username, and clearing a score | VaultX | `authentik_policies_reputation.view_reputation`, `authentik_policies_reputation.delete_reputation` |
| Failed logins on the dashboard ([bewaking.md](bewaking.md)) and *Clean up in Authentik* ([sso-migratie.md](sso-migratie.md)) | VaultX | `authentik_events.view_event`, `authentik_core.view_provider`, `authentik_core.view_application` |
| System status: `authentik`, `outposts` and `ldap` ([bewaking.md](bewaking.md)) | VaultX | `authentik_outposts.view_outpost`, `authentik_providers_ldap.view_ldapprovider` |
| Expiry overview: certificates ([verloopoverzicht.md](verloopoverzicht.md)) | VaultX | `authentik_crypto.view_certificatekeypair`, `authentik_brands.view_brand`, `authentik_providers_oauth2.view_oauth2provider`, `authentik_providers_saml.view_samlprovider`, `authentik_providers_ldap.view_ldapprovider`, `authentik_providers_proxy.view_proxyprovider` |
| Config backup ([config-export.md](config-export.md)) and network change ([netwerkwissel.md](netwerkwissel.md)) | VaultX | `authentik_core.view_application`, `authentik_providers_oauth2.view_oauth2provider`, `authentik_providers_proxy.view_proxyprovider`, `authentik_providers_ldap.view_ldapprovider`, `authentik_outposts.view_outpost`, `authentik_core.view_group`, `authentik_policies.view_policybinding` |
| Access: recovery link for a user | VaultX herstellink | `authentik_core.view_user`, `authentik_core.reset_user_password` |
| Inviting someone into a team ([teams-authentik.md](teams-authentik.md#inviting-someone-plugin-uitnodigen)) | VaultX uitnodigen | `authentik_flows.view_flow`, `authentik_core.view_group`, `authentik_stages_invitation.view_invitation`, `authentik_stages_invitation.add_invitation`, `authentik_stages_invitation.delete_invitation` |
| Setting up and removing the LDAP outpost ([ldap-outpost.md](ldap-outpost.md)) | VaultX LDAP-outpost | `authentik_providers_ldap.view_ldapprovider`, `authentik_providers_ldap.add_ldapprovider`, `authentik_providers_ldap.delete_ldapprovider`, `authentik_outposts.add_outpost`, `authentik_outposts.delete_outpost`, `authentik_outposts.view_outpostserviceconnection`, `authentik_core.view_user`, `authentik_core.add_user`, `authentik_core.delete_user`, `authentik_rbac.view_role`, `authentik_rbac.add_role`, `authentik_rbac.change_role`, `authentik_rbac.delete_role`, `authentik_rbac.assign_role_permissions`, `authentik_core.add_token`, `authentik_core.view_token`, `authentik_core.view_token_key` |
| MFA on the LDAP outpost ([ldap-outpost.md](ldap-outpost.md#mfa-on-the-ldap-outpost)) | VaultX LDAP-outpost | `authentik_providers_ldap.change_ldapprovider`, `authentik_flows.view_flow`, `authentik_flows.add_flow`, `authentik_flows.delete_flow`, `authentik_flows.view_flowstagebinding`, `authentik_flows.add_flowstagebinding`, `authentik_stages_identification.add_identificationstage`, `authentik_stages_identification.delete_identificationstage`, `authentik_stages_password.add_passwordstage`, `authentik_stages_password.delete_passwordstage`, `authentik_stages_authenticator_validate.view_authenticatorvalidatestage`, `authentik_stages_authenticator_validate.add_authenticatorvalidatestage`, `authentik_stages_authenticator_validate.delete_authenticatorvalidatestage`, `authentik_stages_user_login.add_userloginstage`, `authentik_stages_user_login.delete_userloginstage`, `authentik_policies_expression.add_expressionpolicy`, `authentik_policies_expression.delete_expressionpolicy`, `authentik_policies.add_policybinding` |

The LDAP outpost gives its own bind account `authentik_providers_ldap.search_full_directory` on that one
provider; that permission does not belong to the Vault-X token. A test (`tests/test_authentik_rechten.py`)
keeps the blueprint, this table, the docs and the code in line, and CI imports the blueprint into a real
Authentik and does with the service account what Vault-X does.
