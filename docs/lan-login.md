# Logging in from outside and at home

**Principle (owner, 1/12): Authentik and LDAP are an addition, not a conversion.** Your regular Vault-X
login (email or user name, password and a second step) always keeps working: for the extension, when
Authentik or the LDAP cluster is down, and also from outside (remotely, 4G).

## Default

- **Authentik stays the default button.** Under the button is *Log in without Authentik*: it opens the
  form for your Vault-X password. With `/login?lokaal=1`, on an address where Authentik cannot work (the
  LAN IP) or after an error (e.g. *Authentik cannot be reached right now*) the form is open at once.
- **From outside** (a domain name like `https://vaultx.example.com`, through NPM):
  - **Second step required**: after your password always a code from your authenticator app or your
    security key (or the recovery code). Without a second step Vault-X refuses with the same
    general answer as for a wrong password; the login page says how to set one up (at home, through an SSH
    tunnel, or after a login through Authentik, on your account page).
  - **Limit per IP**: after 10 failed logins from one IP within 15 minutes, no attempts for a while
    (`VAULTX_EXTERNAL_LOGIN_MAX_FAILED_PER_IP`, `VAULTX_EXTERNAL_LOGIN_WINDOW_MINUTES`), on top of the
    lock per account (5 failures, 15 minutes).
  - **Notification to ntfy** on a successful local login from outside (how: password + code or key; per
    account and device at most once per hour). Who, from which IP and with which browser is in the
    audit log, not in the notification. Set up: plugin *Notifications (ntfy)*, `NTFY_TOKEN` or
    *Integrations* > *Notifications (ntfy)* ([ntfy.md](ntfy.md)).
  - In the audit log: `auth.login` with `van_buitenaf: true`, or refused with the reason.
  - **LDAP login and a temporary password** (account recovery) only work at home.
  - A password session without a second step (started at home) does not work from outside: you log in
    again there.
- **On the home network** (e.g. `https://192.168.1.160`): everything as before, also without a second
  step and through *Authentik (LDAP)*.
- **Not affected:** the Bitwarden clients (extension, app) with your master password, the vault itself
  and the dashboard API with an API key.

Making the second step from outside optional (not recommended): `VAULTX_EXTERNAL_LOGIN_REQUIRE_MFA=false`.

## Strict mode: only Authentik from outside

With `VAULTX_PASSWORD_LOGIN_LAN_ONLY=true` the old behaviour applies (SSO step 4): from outside only
*Log in with Authentik*, the login page redirects at once, `/auth/password`, `/auth/ldap`, the recovery
request and the second step answer 403, and a password or LDAP session does not work from outside.
Watch out: if Authentik is down then, you cannot get into Vault-X from outside.

## Standalone: never redirect to the domain name

Vault-X works on its own on every address, also when Authentik, NPM or the domain name is down. On an IP
address or LAN name (`https://192.168.1.160`, `http://192.168.1.157`, `vaultx.lan`):

- the login page **never** redirects: not to `VAULTX_PUBLIC_URL`, not to Authentik, not silently
  either. You always get the form for email + master password (+ second step);
- `?lokaal=1` stays in force until you close the tab: also when your session expires and the web app
  sends you back to the login page, it does not go to Authentik;
- the button *Log in through Authentik (on vaultx.example.com)* stays a plain link you click yourself.

The former redirect of plain http on an IP address to https (#69, `VAULTX_HTTP_REDIRECT`) is dropped:
the variable no longer does anything. If you don't want to type a password over plain http, use
`https://<IP>` (self-signed certificate) or the domain name.

## What counts as the home network

1. The address in the browser is a private IP or loopback (`192.168.x.x`, `10.x`, `127.0.0.1`), a name
   without a dot, or ends in `.lan`, `.local`, `.home.arpa` or `.internal`, **and** the client itself is
   on the home network: its address (behind `VAULTX_TRUSTED_PROXIES`: the real client from
   `X-Forwarded-For`) is in `VAULTX_LAN_NETWORKS`. The browser chooses the address it sends, so a
   port-forward straight to Vault-X with `Host: vaultx` still counts as outside.
2. On any other domain name (also from `VAULTX_EXTRA_ORIGINS`): only if `VAULTX_TRUSTED_PROXIES` is set
   (the IP of NPM, comma-separated) and the client's real IP from `X-Forwarded-For` is in
   `VAULTX_LAN_NETWORKS` (the private networks by default). Without `VAULTX_TRUSTED_PROXIES` a domain
   name is always "from outside": behind NPM Vault-X would otherwise see the IP of NPM, which is on the
   LAN itself.

If you want Vault-X on `vaultx.example.com` from home (split DNS) to count as the home network (no
required second step, no ntfy notification), set `VAULTX_TRUSTED_PROXIES=<IP of NPM>`. Vault-X's default
nginx config (`deploy/debian/nginx-vaultx.conf` with `nginx-realip.conf`) already takes the real client
IP from NPM's `X-Forwarded-For` and only passes that on; then best limit `set_real_ip_from` in
`/etc/vaultx/nginx-realip.conf` to the IP of NPM. Without that setting a login on the domain name
always counts as "from outside".

!!! warning "Narrow `set_real_ip_from`"
    The shipped `nginx-realip.conf` and the Docker image trust `X-Forwarded-For` from every private
    address, so they work behind NPM without setup. A device on the LAN that reaches Vault-X's nginx
    directly can then claim any address in that header: it can dodge the per-address login limits and
    write invented addresses into the audit log (it can never make itself look like it is on the LAN
    from outside, and the per-account lockouts still apply). Replace the three lines with only the IP
    of NPM.

### Cloudflare in front of NPM

If Cloudflare (proxy, orange cloud) is in front of NPM, every request reaches NPM from a Cloudflare
address. Vault-X then takes the address Cloudflare itself puts in `CF-Connecting-IP`, for the audit log,
the sessions, the rate limits on logins and the notifications (web check 13/12). Only if the request
really comes from a Cloudflare address (the list from https://www.cloudflare.com/ips/ is built into
Vault-X): whoever connects directly cannot use that header to claim another address. You don't need to
set anything for that. Without Cloudflare in front, set `VAULTX_TRUST_CLOUDFLARE=false` so the header
is never believed; if Cloudflare publishes new ranges before Vault-X does, list them in
`VAULTX_CLOUDFLARE_RANGES` (comma-separated, replaces the built-in list). If you want NPM itself to see the real address too (logs, access lists), set
`set_real_ip_from` for the Cloudflare addresses with `real_ip_header CF-Connecting-IP` in NPM.

Vault-X's nginx only believes `X-Forwarded-Proto` (http or https) if the request came through an address
from `set_real_ip_from`. Whoever connects directly to the node and sends `X-Forwarded-Proto: https`
themselves gets the real scheme. A test in CI (job *docker*) checks that. Whether it is right through
NPM, `doctor` tells (check `proxy`): if it says *Vault-X sees requests as http*, the IP of NPM is not in
`set_real_ip_from`.
