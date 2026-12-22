# Logging in through a header

Some apps accept the user in a header when they are behind a trusted proxy: `Remote-User` (many
apps), `X-WEBAUTH-USER` (Grafana), `X-Forwarded-User`, ... When Authentik is in front of the app
(forward auth, set up by Vault-X), nginx in NPM already knows the user. Vault-X can pass it on as a
header: you are then signed in to the app at once, without a second login.

This is only NPM config, not a connector to the app.

## Turn it on

**Catalog → app → Proxy hosts → Log in through a header.** Choose the header the app expects and the
value: user name, email, name or uid from Authentik. **Preview** shows what changes in NPM; **Apply**
carries it out through Manage NPM, with a journal, a check afterwards and automatic rollback.

The card is only on hosts that Vault-X protected with Authentik. Without Authentik in front, anyone can
send the header themselves.

## What Vault-X puts in NPM

In every custom location with Vault-X's Authentik protection:

```nginx
# >>> vaultx:header-login (Remote-User = gebruikersnaam uit Authentik)
proxy_set_header Remote-User $authentik_username;
# <<< vaultx:header-login
```

In *Advanced* of the host, for all locations:

```nginx
# >>> vaultx:header-login (Remote-User van buitenaf geweigerd)
if ($http_remote_user) {
    return 400;
}
# <<< vaultx:header-login
```

`proxy_set_header` already overwrites a header that was sent along, but only in those locations. The
refusal at server level also applies to a location without Authentik, e.g. your own `location /api`
in Advanced. So nobody can pose as another user by sending the header themselves.

## Turn it off

**Turn off** removes passing the header on, but keeps the refusal: as long as the app trusts the
header, it must stay refused from outside. If you also turn off the header login in the app itself,
you can remove the refusal through **Manage NPM** (you may change the block `vaultx:header-login`
there).

If you remove the Authentik protection (or roll back an SSO migration), passing the header on goes
with it. The refusal stays.

## Watch out

- The app must only be reachable through NPM. If it also listens directly on the LAN, whoever reaches
  it there can set the header themselves. Set NPM as a trusted proxy in the app (e.g. Grafana
  `[auth.proxy] whitelist`), or let the app listen only on an internal network.
- nginx drops a header with an underscore (`_`) by default; Vault-X only accepts letters, digits and
  dashes.
- You cannot choose headers that nginx, NPM or Authentik set themselves (`Host`, `Authorization`,
  `X-authentik-*`, ...).
