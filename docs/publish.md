# Publishing an app

With **Publish app** an organization admin puts a new app online in one step. Vault-X:

1. creates a new proxy host in Nginx Proxy Manager (NPM): domain, the app behind it (scheme, host,
   port), a certificate that is already in NPM or a new Let's Encrypt certificate that NPM requests
   first, force TLS, HSTS, HTTP/2, websockets and "Block Common Exploits";
2. protects it with Authentik, with the same config and the same Authentik side as **Protect with
   Authentik** ([npm.md](npm.md), sections 5 and 6): proxy provider, application, group binding for
   the organization or a team, outpost;
3. sets the CSS theme and the security headers in the app;
4. reads the host and puts the app in the **catalog**.

The same admin can then also **unpublish** the app: Vault-X deletes the host from NPM, cleans up in
Authentik what it created and removes the app from the catalog. Vault-X only deletes hosts it
published itself.

For this Vault-X only talks to NPM and Authentik, not to the app itself.

Tested against NPM 2.16.0 and Authentik 2026.8.3, with signing in in a real browser
(`e2e/publish_e2e.py`, also in CI).

## Up front

- An NPM connection with **Vault-X may change** on. The NPM account needs *Proxy Hosts: Manage*, and
  *Certificates: View* to choose a certificate; *Certificates: Manage* to have a new Let's Encrypt
  certificate requested ([npm.md](npm.md), section 1).
- The **Authentik outpost URL** on the connection (how nginx in NPM reaches the outpost) and, to
  have the Authentik side created automatically, an **outpost** ([npm.md](npm.md), section 6).
  Without an outpost Vault-X creates nothing in Authentik; then a provider that covers the domain
  must already exist, e.g. a domain-level provider.
- A **certificate in NPM** that covers the domain, e.g. a wildcard `*.example.be`, or choose
  **Request new Let's Encrypt certificate** (see below).
- Optionally a **CSS theme template** on the connection, e.g. `https://css.example.be/{app}.css`.
  `{app}` becomes the name of the app in lowercase with dashes (*Proxmox VE* becomes
  `proxmox-ve`). The theme can still be changed per app in the form.

## In the UI

**NPM → connection → Publish app.** Fill in name, domain and the app behind it. Vault-X picks a
certificate that covers the domain by itself (✓ in the list) and fills in the theme according to
the template. **Preview** first shows the checks, the steps in Authentik, NPM and the catalog, and
the full config of the new host. Only **Publish** changes anything.

A published host gets the label *published by Vault-X* in the host list and an **Unpublish**
button. Every publication is in the journal *Changes by Vault-X* and in the audit log
(`npm_host.publish`, `npm_host.unpublish`).

## What Vault-X creates in NPM

For `pve.example.be` to `https://192.168.0.10:8006`, with a wildcard certificate, outpost
`http://192.168.0.244:9000` and theme `https://css.example.be/proxmox.css` (the comments in the
config are Vault-X's own markers and stay in Dutch):

**Advanced of the host**

```nginx
# Gepubliceerd door VaultX
# vaultx.app = Proxmox VE
# >>> vaultx:authentik (beheerd door VaultX, niet met de hand wijzigen)
proxy_buffers 8 16k;
proxy_buffer_size 32k;
port_in_redirect off;

location /outpost.goauthentik.io {
    proxy_pass              http://192.168.0.244:9000/outpost.goauthentik.io;
    proxy_set_header        Host $host;
    proxy_set_header        X-Original-URL $scheme://$http_host$request_uri;
    add_header              Set-Cookie $auth_cookie;
    auth_request_set        $auth_cookie $upstream_http_set_cookie;
    proxy_pass_request_body off;
    proxy_set_header        Content-Length "";
}

location @goauthentik_proxy_signin {
    internal;
    add_header Set-Cookie $auth_cookie;
    return 302 /outpost.goauthentik.io/start?rd=$scheme://$http_host$request_uri;
}
# <<< vaultx:authentik
```

**Custom location `/`** to the app, with in its Advanced:

```nginx
# >>> vaultx:authentik (beheerd door VaultX, niet met de hand wijzigen)
# vaultx:created-location
auth_request     /outpost.goauthentik.io/auth/nginx;
error_page       401 = @goauthentik_proxy_signin;
auth_request_set $auth_cookie $upstream_http_set_cookie;
add_header       Set-Cookie $auth_cookie;
auth_request_set $authentik_username $upstream_http_x_authentik_username;
...                                   (also groups, entitlements, email, name, uid)
proxy_set_header X-authentik-username $authentik_username;
...
# <<< vaultx:authentik
# >>> vaultx:app (thema en headers, ingesteld bij publiceren)
sub_filter '</head>' '<link rel="stylesheet" type="text/css" href="https://css.example.be/proxmox.css"></head>';
sub_filter_once on;
proxy_set_header Accept-Encoding "";
add_header X-Xss-Protection "1; mode=block" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "SAMEORIGIN" always;
add_header Referrer-Policy "no-referrer";
add_header Content-Security-Policy "frame-ancestors 'self'";
# <<< vaultx:app
```

Why a custom location `/` and not `location / { ... }` in Advanced: with its own `location /` in
Advanced, NPM turns off its own location, and then access lists and the switches for websockets and
HSTS do nothing anymore. In the custom location NPM itself sets `proxy_pass`, the `Host` and
`X-Forwarded-*` headers, websockets and HSTS. Setting the same headers again would send them twice
to the app or the browser. HSTS therefore comes from the switch in NPM, without
`includeSubDomains`.

`proxy_set_header Accept-Encoding ""` is needed for the theme: otherwise the app returns compressed
HTML and `sub_filter` does not find the `</head>`.

## New Let's Encrypt certificate

Choose **Request new Let's Encrypt certificate** in the certificate list. Vault-X then first has NPM
request a certificate for exactly that domain, with an HTTP challenge, and waits until it is there
(up to 5 minutes). Only then come the Authentik side and the host.

- Let's Encrypt checks via `http://<domain>/.well-known/acme-challenge/`: the domain must point to
  your router in public DNS, and port 80 must reach NPM. For a domain that only exists on the LAN,
  use a wildcard certificate (DNS challenge, created via **Manage NPM**).
- If the request fails, Vault-X stops right away: there is then nothing new in NPM or Authentik, and
  NPM's error message is in the journal.
- If a later step fails (Authentik, nginx, the check afterwards), Vault-X also deletes the new
  certificate when rolling back.
- If an existing certificate already covers the domain, the preview warns: Let's Encrypt limits the
  number of new certificates per domain.

NPM renews the certificate itself afterwards. If that fails, you see it on the dashboard
([bewaking.md](bewaking.md), *Certificates*).

## Checks

The preview refuses (nothing changed) when:

- the domain is already on a proxy host in NPM, or is not a valid domain name;
- the chosen certificate does not cover the domain (a wildcard covers one level), no longer exists
  or has expired;
- the Authentik side is not possible: no group `vaultx:<organization>` (or
  `vaultx:<organization>/<team>`) in Authentik, a provider in proxy mode for that domain, the
  outpost no longer exists (see [npm.md](npm.md), section 6);
- writing is off on the connection, or the outpost URL is missing.

It warns when Vault-X cannot reach the app itself (Vault-X tries a TCP connection; NPM is sometimes in
another network and can), when the certificate expires within 14 days, when there is no TLS, or
when the app goes online without Authentik.

## Run, check, roll back

1. First the Authentik side, so the host comes online protected from the first second. If a step in
   Authentik fails, Vault-X rolls back what it already created and NPM does not change.
2. Create the host in NPM, read it again and check that nginx accepted the config
   (`meta.nginx_online`).
3. Request the host like a visitor without a session, via NPM's proxy port (the connection's check
   address): with Authentik that should give a redirect to Authentik. A new provider loads the
   outpost after a few seconds; Vault-X tries for up to a minute.
4. If 2 or 3 fails, Vault-X deletes the new host from NPM again and rolls back the Authentik side. If
   deleting fails, the status says *Rollback failed* and the journal says which host must be removed
   by hand.
5. If everything works, Vault-X reads the host, puts it in the catalog and remembers that it
   published it.

There is one publication at a time per NPM connection, also across several Vault-X nodes.

## Unpublishing

Only for hosts Vault-X published, and not while the app has an automatic sign-in
([autologin.md](autologin.md); remove that first). Vault-X keeps the full host in the journal,
deletes it from NPM, cleans up the provider and application it created in Authentik, and removes the
app from the catalog. If cleaning up in Authentik fails, the journal says what still has to be
removed by hand.

**Remove protection** on a published host is also possible: the app then stays online without
Authentik, with theme and headers.

## API

| Method | Path | |
| --- | --- | --- |
| GET | `/api/v1/organizations/{org}/npm-connections/{id}/certificates` | Certificates in NPM, without keys |
| POST | `/api/v1/organizations/{org}/npm-connections/{id}/publish/preview` | Preview: checks, steps, the new host |
| POST | `/api/v1/organizations/{org}/npm-connections/{id}/publish` | Publish; answers with the change (`applied`, `rolled_back`, `rollback_failed`, `refused`) |
| GET | `/api/v1/organizations/{org}/npm-connections/{id}/hosts/{host}/unpublish` | Preview of unpublishing |
| POST | `/api/v1/organizations/{org}/npm-connections/{id}/hosts/{host}/unpublish` | Unpublish |

Body of `publish` (and `publish/preview`):

```json
{
  "name": "Proxmox VE",
  "domain": "pve.example.be",
  "forward_scheme": "https",
  "forward_host": "192.168.0.10",
  "forward_port": 8006,
  "certificate_id": 3,
  "ssl_forced": true,
  "websockets": true,
  "block_exploits": true,
  "security_headers": true,
  "theme_css_url": "https://css.example.be/proxmox.css",
  "description": null,
  "protect": true,
  "access": "organization",
  "verify": true
}
```
On the connection: `theme_css_template` (empty = no theme).

## Not yet

- Several domains per app in the publish step itself.
- Changing a published app (upstream, theme) from *Publish app*: for now unpublish and publish
  again, or change the host in [Manage NPM](npm-beheer.md) (also Let's Encrypt certificates, access
  lists and custom locations there).
