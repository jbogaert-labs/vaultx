# Runbook: Authentik is down

For when `https://authentik.example.com` does not answer (server, worker or database gone, or a
network change). Everything below works without Authentik. Follow the steps in order.

Does Authentik answer, but only logging in through LDAP fails? See
[runbook-ldap-login.md](runbook-ldap-login.md).

Do you notice it through Vault-X? The dashboard shows "The LDAP outpost of … does not answer" as soon
as the automatic check (every 10 minutes) fails. That can also be the outpost alone: first check
whether Authentik itself still answers.

## 1. Getting into Vault-X

| Where | How |
|---|---|
| On the LAN | `https://<VIP or node IP>/login?lokaal=1`, tab **Vault-X account**, with your Vault-X password (and 2FA). Automatic redirecting is off there. |
| From outside | `https://vaultx.example.com/login?lokaal=1` (or *Log in without Authentik*), with your Vault-X password **and** your second step (authenticator app or key). You get an ntfy notification. Only in strict mode (`VAULTX_PASSWORD_LOGIN_LAN_ONLY=true`) this does not work; use VPN then. |
| Tab "Authentik (LDAP)" | Does not work if the outpost does not reach Authentik. The login page then says "Log in with your Vault-X password". |

A session that was already open through Authentik stays valid until it expires.

## 2. The vault

- The Bitwarden extension, Vault-X Invuller and the web vault unlock with your **master password**.
  "Unlock with Authentik" does not work while Authentik is down; an open vault stays open.
- For every migrated app there is an item **"Break-glass: &lt;app&gt;"** with a local account.

## 3. The apps

| Method of the app | What you notice | What you do |
|---|---|---|
| OIDC (Proxmox, PBS, LabBeacon, …) | The button "Sign in with Authentik" gives an error. | Log in with the local account or the break-glass account. Proxmox: realm **Linux PAM** or **Proxmox VE authentication server**. |
| LDAP (OPNsense, TrueNAS) | Whoever logged in shortly before can often still get in (the outpost remembers binds in *cached* mode until it restarts). Others can't. | Log in with the local account or the break-glass account (OPNsense: `root`, TrueNAS: the local administrator). |
| Forward auth through NPM (NPM, Uptime Kuma, …) | NPM gives an error page (500 or 502): the app cannot be reached through its domain. | Go directly to the LAN address of the app (e.g. NPM admin on port 81). Down for long? See step 4. |

SSH with keys is separate from Authentik and just works.

## 4. Temporarily detaching an app from Authentik

Only needed if Authentik stays away longer and you need an app through its domain.

- **Forward auth:** in Vault-X, *SSO migration* > the app > **Roll back SSO…**. Vault-X first shows what
  changes in NPM and then removes the Authentik config from the proxy host. That only goes through
  NPM, so it works without Authentik. The journal on the NPM page shows the change; you can roll it
  back there too.
- **OIDC and LDAP:** do nothing. Rolling back wants to remove the provider in Authentik and therefore
  fails; the local account already works in the meantime.

## 5. When Authentik is back

1. Logging in through Authentik on `https://vaultx.example.com` works again.
2. Did you detach an app in step 4: migrate it again through *SSO migration* (dry run, then
   **Migrate**). The break-glass account stays valid.
3. On *LDAP outpost* > **Roll out and status**: the outpost must show "connected" again, and the
   button **Test bind** must succeed.
4. Did you use a break-glass account? At that app in *SSO migration* click **New break-glass
   account**, put the new password in the app and test it again.

## What you never do

- Never turn off a local login in an app while Authentik is down.
- From outside you also get into Vault-X without Authentik: *Log in without Authentik*, your Vault-X
  password and your second step (see [lan-login.md](lan-login.md)). You then get an ntfy
  notification. In strict mode (`VAULTX_PASSWORD_LOGIN_LAN_ONLY=true`) that does not work: use VPN
  then.
