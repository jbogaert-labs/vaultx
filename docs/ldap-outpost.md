# Authentik LDAP outpost (SSO step 2)

Apps that do not know OpenID Connect (OPNsense, TrueNAS) sign in via LDAP. There is no separate
OpenLDAP: **Authentik's LDAP outpost** answers the LDAP queries with the users and groups from
Authentik. Your LDAP account and your SSO account are therefore the same, with the same password.

Vault-X sets that up per organization, from the **SSO migration** page (card *LDAP outpost*, visible
as soon as an app of that organization has LDAP as target).

## What Vault-X creates in Authentik

First *Dry run* shows everything that would happen and what stands in the way; nothing changes.
Then *Set up LDAP outpost* creates in one go (and rolls everything back if a step fails):

1. An **LDAP provider** "VaultX LDAP" (with a number added if that name exists) with the chosen
   base DN, bind and search mode *cached* and MFA support on (`password;123456` if you use TOTP).
2. An **application** `vaultx-ldap-<organization>` with bindings for the group
   `vaultx:<organization>` (or the chosen groups). Only those users can bind.
3. A **bind account** `vaultx-ldap-bind-<organization>`: a service account without groups, with an
   app password as bind password and exactly one permission: *search the full directory* on this
   one provider (object permission `search_full_directory`, via its own role
   `vaultx-ldap-bind-<organization>`). No admin rights, no other providers.
4. An **outpost** "VaultX LDAP-outpost" of type LDAP with that provider.

Vault-X stores the bind password encrypted; retrieving it is recorded in the audit log.

## Running the outpost

- **With a service connection** (Docker or Kubernetes, configured in Authentik): choose it when
  setting up. Authentik starts the container itself.
- **Without** (recommended in the homelab): *Deploy and status* gives a `docker compose` snippet
  with the outpost token, for the host next to Authentik:

  ```yaml
  services:
    authentik-ldap:
      image: ghcr.io/goauthentik/ldap:<version of your Authentik>
      restart: unless-stopped
      ports:
        - "389:3389"
        - "636:6636"
      environment:
        AUTHENTIK_HOST: https://authentik.example.com
        AUTHENTIK_INSECURE: "false"
        AUTHENTIK_TOKEN: <outpost-token>
  ```

  `docker compose up -d`, and *Deploy and status* then shows when the outpost last checked in. For
  LDAPS (636), choose a certificate on the provider in Authentik; without a certificate only
  `ldap://` on 389 works (Vault-X warns about that).

## Testing

Under *Address of the outpost*, fill in how Vault-X and the apps reach the outpost (e.g.
`ldaps://192.168.1.162:636`). *Test bind* binds with the bind account and counts the users and
groups it sees. With a username and password it also binds as that user, as OPNsense does. Only
after a successful test can an app go to LDAP on the SSO migration page.

## Monitoring

Every 10 minutes Vault-X itself binds as the bind account on the outpost (like *Test bind*, without
a test user). The card shows under *Monitoring* whether the outpost answers and since when it does
not. If it does not answer, a warning with a link to the page appears at the top of the dashboard.
Only a change (working to down and back) goes into the audit log (`ldap.health`). With several
nodes only one checks per round. A different interval: `VAULTX_LDAP_CHECK_INTERVAL_MINUTES` (0
turns it off). *System status* and `python -m app.cli doctor --only ldap` do the same bind on
request and also check whether Authentik sees a running instance of the outpost and in which version
(see [bewaking.md](bewaking.md)). What to do when it is down:
[runbook-ldap-login.md](runbook-ldap-login.md) (LDAP only) and
[runbook-authentik-plat.md](runbook-authentik-plat.md) (all of Authentik).

## Settings for the apps

*Show LDAP settings* gives everything to copy over, with a copy button and *Store in my vault*
(vault item "LDAP-bindaccount (Authentik)", not filled in automatically):

| | OPNsense (System > Access > Servers) | TrueNAS (Credentials > Directory Services > LDAP) |
|---|---|---|
| Server | host and port of the outpost, *SSL - Encrypted* for 636 | hostname of the outpost, SSL *ON* |
| Base DN | the base DN | the base DN |
| Bind | bind DN and bind password | bind DN and bind password |
| Users | *User naming attribute* `cn`, *Authentication containers* `ou=users,<base DN>` | |
| Groups | *Read properties*, *Synchronize groups* on | group privileges on `vaultx:<organization>` |

OPNsense stays last: only convert it when all other apps work and the break-glass account has been
tested.

## Permissions of the Vault-X service account in Authentik

On top of the permissions from [npm.md](npm.md) and [autologin.md](autologin.md):

```
authentik_providers_ldap.view_ldapprovider
authentik_providers_ldap.add_ldapprovider
authentik_providers_ldap.delete_ldapprovider
authentik_outposts.add_outpost
authentik_outposts.delete_outpost
authentik_outposts.view_outpostserviceconnection
authentik_core.view_user
authentik_core.add_user
authentik_core.delete_user
authentik_rbac.view_role
authentik_rbac.add_role
authentik_rbac.change_role
authentik_rbac.delete_role
authentik_rbac.assign_role_permissions
authentik_core.add_token
authentik_core.view_token
authentik_core.view_token_key
```

Permissions in Authentik go through roles: Vault-X creates a role `vaultx-ldap-bind-<organization>`
per organization with only `search_full_directory` on this one provider and puts only the bind
account in that role. If you use an admin's token, you do not need this list.

## MFA on the LDAP outpost

The provider Vault-X creates has MFA support on. Whether a second factor is also *required* depends
on the bind flow. Authentik's default flow only asks a second factor from those who already have an
authenticator; whoever has none binds with just the password. The card shows under *Second factor
for LDAP login* how it is now: **none**, **optional** or **required**, and whether it works with a
code, a Duo push or both.

This is how you sign in to an LDAP app:

- **Code**: password, semicolon, the 6 digits from your authenticator app: `password;123456`. An
  Authentik recovery code works too.
- **Push (Duo)**: only the password; Authentik sends a push that you approve.
- WebAuthn/FIDO2 is not possible over LDAP.

*Make MFA required…* first shows what Vault-X does and, after *Yes*, creates its own flow
`vaultx-ldap-mfa-<organization>`: identification, password (app passwords too), authenticator
validation (code, recovery code or Duo; without authenticator: refused) and login. Vault-X's bind
account is a service account and skips the authenticator validation (expression policy
`vaultx-ldap-mfa-<organization>-geen-serviceaccounts`); otherwise monitoring would fail. If a step
fails, Vault-X cleans everything up again and the old flow stays.

Note: whoever has no authenticator in Authentik yet can no longer sign in via LDAP afterwards. Set
up an authenticator in Authentik first (*Settings > MFA devices*). The app's break-glass account
keeps working.

*Restore previous flow* puts back the flow from before and deletes Vault-X's flow, stages and
policy. *Remove* on the outpost cleans them up too. If you put the bind flow back by hand in
Authentik (e.g. because Vault-X was down), the card shows **Clean up Vault-X flow**: that only cleans
up and leaves your choice in place. See [runbook-ldap-login.md](runbook-ldap-login.md).

The Invuller fills in `password;code` by itself (see [invuller.md](invuller.md), LDAP apps).

Extra permissions for the Vault-X service account:

```
authentik_providers_ldap.change_ldapprovider
authentik_flows.view_flow
authentik_flows.add_flow
authentik_flows.delete_flow
authentik_flows.view_flowstagebinding
authentik_flows.add_flowstagebinding
authentik_stages_identification.add_identificationstage
authentik_stages_identification.delete_identificationstage
authentik_stages_password.add_passwordstage
authentik_stages_password.delete_passwordstage
authentik_stages_authenticator_validate.view_authenticatorvalidatestage
authentik_stages_authenticator_validate.add_authenticatorvalidatestage
authentik_stages_authenticator_validate.delete_authenticatorvalidatestage
authentik_stages_user_login.add_userloginstage
authentik_stages_user_login.delete_userloginstage
authentik_policies_expression.add_expressionpolicy
authentik_policies_expression.delete_expressionpolicy
authentik_policies.add_policybinding
```

## Removing

*Remove* deletes outpost, bind account, application and provider in Authentik. If the outpost ran
by hand, also stop the container. Apps that sign in via LDAP stop working afterwards; the
break-glass account stays.

## Test against a real Authentik

`e2e/ldap_outpost_e2e.py` (CI job *autologin-e2e*): service account with exactly the permissions
above, set up, start the outpost container with the snippet from Vault-X, bind with the bind account,
alice (member) can and eve (not a member) cannot, and remove.

## Signing in to Vault-X via LDAP (FR-606)

Next to *Sign in with Authentik* (OIDC) you can choose **Authentik (LDAP)** on the login page:
username and password of your Authentik account, and the code from your authenticator app if you
use MFA (Vault-X then binds with `password;code`). Handy when Authentik's web flow does not work but
the outpost does (it caches users), and on the LAN without forwarding.

- **Which outpost:** `VAULTX_LDAP_URL` and `VAULTX_LDAP_BASE_DN` (and `VAULTX_LDAP_VERIFY_TLS`) if
  you set them; otherwise the first LDAP outpost from the SSO migration page that was tested. Without
  an outpost the login page does not show the choice. Turning it off:
  `VAULTX_LDAP_LOGIN_ENABLED=false`.
- **The same account as via OIDC:** the `uid` the outpost returns is the `sub` Authentik sends in
  OIDC by default (*hashed user ID*), so no second account appears. Vault-X deliberately links only on
  that uid, not on e-mail or username (a user can sometimes change those). If Vault-X's OIDC provider
  uses another *Subject mode*, set it to *Based on the User's hashed ID*.
- **Group sync:** `memberOf` gives the same groups as OIDC: `vaultx:<org>`, roles and teams, and
  `VAULTX_OIDC_ADMIN_GROUPS` for admins, updated on every sign-in.
- **E-mail as login:** Vault-X looks up the e-mail address with the outpost's bind account (only for
  an outpost from the SSO migration page).
- **Guessing:** after 5 wrong attempts per username (20 per IP) no more attempts for a quarter of an
  hour (`VAULTX_LDAP_LOGIN_MAX_FAILED`, `VAULTX_LDAP_LOGIN_LOCKOUT_MINUTES`); everything in the audit
  log with `method: ldap`.
- An LDAP sign-in does not open the vault via Authentik (*Open vault with Authentik* needs an OIDC
  sign-in with MFA); your master password works as always.
