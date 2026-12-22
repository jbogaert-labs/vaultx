# Automatic login through Authentik (OIDC)

The main scenario of the assignment: a user who is already signed in to Authentik opens an app behind
NPM (e.g. `https://grafana.example.com`) and is in at once. No second login, no password for the app.

Vault-X does that with method 4 of the design (02b, "Authentik integration flows"): the app itself
becomes an OpenID Connect client of Authentik. No shared password that can leak, MFA and removing users
apply automatically, the app sees real users, and Vault-X is not in the login path (the app keeps working
if Vault-X fails).

For this Vault-X only connects to **Authentik** (and to NPM, where the app and its URL come from). It
does not talk to the app itself: you fill in the issuer, client ID and secret in the app.

## 1. What Vault-X does

The page of an app in the catalog has the card **Automatic login**. After *Set up automatic login* →
*View preview* → *Set up*:

1. **In Authentik** Vault-X creates:
   - an OAuth2/OpenID provider `VaultX login: <domain>` (confidential client, refresh tokens, ID tokens
     signed with Authentik's default certificate), with exactly the redirect URIs you gave;
   - an application `vaultx-login-<domain>`, with the app URL as start page;
   - group bindings for who may sign in: the members of the organization, of one team, or everyone
     (the same `vaultx:` group convention as in [docs/authentik.md](authentik.md)). Only an instance
     administrator can choose "Everyone".

   Redirect URIs of an organization administrator must go to a domain of the app or of an NPM host of
   that organization; otherwise the preview blocks. An instance administrator only gets a warning
   there.

   Vault-X chooses the client secret itself (64 characters) and keeps it encrypted.
2. **Show settings** gives what you fill in in the app: issuer, discovery URL, client ID, client
   secret, scopes, authorization, token, userinfo and logout URL. Usually the discovery URL (or
   issuer), client ID and secret are enough.
3. You turn the login on in the app and sign in to test. Let the app redirect to Authentik
   automatically (many apps have an option like "auto login"), then whoever is already signed in to
   Authentik gets in at once.

If a step in Authentik fails, Vault-X removes what it already created. In the preview Vault-X refuses in
advance if:

- there is no valid redirect URI (absolute http(s) URL);
- the app has no valid URL;
- the Authentik group for the chosen access does not exist;
- Authentik's default flows or scope mappings are missing;
- the app already has an automatic login.

**Remove** deletes the application and provider in Authentik. Then turn the login off in the app
itself too. An app with automatic login cannot be removed from the catalog while the login is there.

## 2. Redirect URI

The redirect URI is the address on which the app receives Authentik's code. It is in the app's
documentation, under OpenID Connect or OAuth, and Authentik only accepts exactly that URI. Examples and
full guides per app are at the [Authentik integrations](https://integrations.goauthentik.io/); for
Grafana it is `https://grafana.example.com/login/generic_oauth`.

What the app does with the user (roles, new accounts) you set in the app. Authentik sends
`preferred_username`, `email`, `name` and `groups`; with the `vaultx:` groups the app can assign roles.

## 3. Setting up

1. **Service account in Authentik**: the permissions from
   [docs/npm.md, section 6](npm.md#6-creating-the-authentik-side-automatically), plus:

   | Permission | Why |
   | --- | --- |
   | `authentik_providers_oauth2.view_oauth2provider`, `add_oauth2provider`, `delete_oauth2provider` | Find, create and clean up the OIDC provider |
   | `authentik_providers_oauth2.view_scopemapping` | Find the default scopes (openid, email, profile, offline_access) |
   | `authentik_crypto.view_certificatekeypair` | Find the certificate for the ID tokens |

   `change_oauth2provider` is not needed: Vault-X passes the client secret itself and does not need to
   read it back (Authentik does not show the secret to an account without that permission).
2. **On the Vault-X server**:
   - `VAULTX_AUTHENTIK_API_TOKEN` as in [npm.md](npm.md#6-creating-the-authentik-side-automatically);
   - `VAULTX_AUTHENTIK_PUBLIC_URL`: the URL of Authentik as browsers and apps use it (goes into the
     settings for the app). Empty = scheme and host of `VAULTX_OIDC_ISSUER`, which is usually right;
   - `VAULTX_AUTHENTIK_SIGNING_KEY`: name of the certificate for the ID tokens (default `authentik
     Self-signed Certificate`).
3. **The app** must reach Authentik itself on that public URL (token and userinfo URL). Some apps
   refuse a user without an email address: give users an email address in Authentik.

## 4. Together with "Protect with Authentik"

If the host is also behind Authentik forward auth, it still works: the user already has an Authentik
session, so the outpost lets them through and the app gets a code from Authentik at once (implicit
consent). Forward auth is then not strictly needed anymore: the app asks for the sign-in itself.

## 5. Security

- The client secret is stored AES-GCM encrypted in `app_logins` (key derived from
  `VAULTX_SECRET_KEY`). *Show settings* returns it to administrators of the organization and is in the
  audit log (`app_login.config_viewed`).
- The redirect URIs are *strict* in Authentik: a code only goes to those URLs.
- Members see that there is an automatic login, but not the secret, and cannot change anything.
  Refused attempts are in the audit log.
- It works over http, but codes and tokens then travel unencrypted over the network; Vault-X warns in
  the preview.

## 6. API

| Method | Path | What |
| --- | --- | --- |
| GET | `/api/v1/organizations/{org}/applications/{app}/login` | State, suggested app URL and the current login |
| POST | `.../login/preview` | Preview; changes nothing |
| POST | `.../login` | Set up (`redirect_uris`, `access`, optional `app_url`) |
| GET | `.../login/config` | Settings with client secret (administrators, in the audit log) |
| POST | `.../login/remove` | Remove (clean up in Authentik) |

## 7. Tested

`e2e/autologin_e2e.py` against real Authentik 2026.8.3, with a service account with exactly the
permissions above. The test plays the app itself: a small OIDC client that sends visitors without a
session straight to Authentik and checks the ID token (RS256 signature, issuer, audience). In Chromium:
carol signs in to Authentik, opens the app and is in at once, without a sign-in step; alice gets in
through the Authentik sign-in; eve (not a member) is refused by Authentik. Also in CI (job
`autologin-e2e`).
