# Vault-X on a Debian container without Docker

For running Vault-X directly on a Debian 13 (Trixie) LXC/CT, with Nginx Proxy Manager in front. For
Docker: see the README.

**Proxmox LXC:** turn on *Options → Features → Nesting* for the container. Without nesting the
service's systemd hardening fails with `status=226/NAMESPACE`. Proxmox templates have no `sudo`;
the commands below therefore use `runuser`.

## 1. Packages

```bash
apt update
apt install -y nginx git curl python3 python3-venv postgresql

# Node 22: the frontend (react-router, Mermaid) needs Node 22.12 or newer, Debian 13 ships 20
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
```

Debian 13 ships PostgreSQL 17; that works. For PostgreSQL 18, use the PGDG repository.

## 2. Database

First check the encoding with `runuser -u postgres -- psql -l`. A bare Proxmox template has no
locale, so the cluster ends up in `SQL_ASCII`; the migration then fails with `TypeError: cannot use
a string pattern on a bytes-like object`. If it says `SQL_ASCII`, recreate the cluster in UTF-8 (on
a fresh installation nothing is lost):

```bash
pg_dropcluster 17 main --stop
pg_createcluster 17 main --locale C.UTF-8 --start
```

Then the role and the database:

```bash
runuser -u postgres -- createuser vaultx --pwprompt
runuser -u postgres -- createdb vaultx --owner vaultx --encoding UTF8 --locale C.UTF-8 --template template0
```

## 3. Code and Python environment

```bash
useradd --system --home /opt/vaultx --shell /usr/sbin/nologin vaultx
git clone https://github.com/jbogaert-labs/vaultx.git /opt/vaultx
python3 -m venv /opt/vaultx/venv
/opt/vaultx/venv/bin/pip install -r /opt/vaultx/backend/requirements.txt

cd /opt/vaultx/frontend && npm ci && npm run build   # produces frontend/dist
```

## 4. Configuration

```bash
mkdir -p /etc/vaultx
cp /opt/vaultx/deploy/debian/vaultx.env.example /etc/vaultx/vaultx.env
chmod 640 /etc/vaultx/vaultx.env && chgrp vaultx /etc/vaultx/vaultx.env
```

Fill in at least `VAULTX_DATABASE_URL`, `VAULTX_PUBLIC_URL` and `VAULTX_SECRET_KEY`. The
`VAULTX_OIDC_*` values are only needed if you sign in through Authentik (see
[authentik.md](authentik.md)); leave them empty otherwise. In `/etc/vaultx/vaultx.env`:

```
VAULTX_DATABASE_URL=postgresql+psycopg://vaultx:PASSWORD@127.0.0.1:5432/vaultx
VAULTX_PUBLIC_URL=https://vaultx.example.com
VAULTX_SECRET_KEY=...            # openssl rand -base64 48
```

All other options are listed with their default value in `deploy/debian/vaultx.env.example`. With
Authentik, an account in the Authentik group `vaultx-admins` is an administrator; without it, create
the first administrator in step 7.

The session cookie is `Secure`: signing in only works over HTTPS (via NPM). If you test over plain
http temporarily, set `VAULTX_COOKIE_SECURE=false` and `VAULTX_PUBLIC_URL=http://...`, and revert it
as soon as NPM is in front.

## 5. systemd and nginx

```bash
cp /opt/vaultx/deploy/debian/vaultx.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now vaultx
curl --retry 10 --retry-delay 2 --retry-connrefused http://127.0.0.1:8000/health   # the first start takes a few seconds

/opt/vaultx/deploy/debian/tls-cert.sh       # self-signed certificate for https on the container
cp /opt/vaultx/deploy/debian/nginx-realip.conf /etc/vaultx/   # put the IP of your NPM host here
cp /opt/vaultx/deploy/debian/nginx-vaultx.conf /etc/nginx/sites-available/vaultx
ln -s /etc/nginx/sites-available/vaultx /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload-or-restart nginx
```

### Directly via https on the container

The web vault encrypts in the browser with WebCrypto, and a browser only offers that over https
(except on `localhost`). If you open Vault-X without NPM on the container's IP, it must therefore be
`https://<IP>`; over `http://<IP>` Vault-X shows "WebCrypto is not available". That is why the local
nginx also listens on port 443 with a self-signed certificate:

- `deploy/debian/tls-cert.sh` creates it once in `/etc/vaultx/tls/` (`vaultx.crt`, `vaultx.key`),
  valid for 9999 days, for the host name and all IP addresses of the container. `update.sh` calls
  it on every update; an existing certificate stays.
- The container got a different IP address: `/opt/vaultx/deploy/debian/tls-cert.sh --renew`.
- Using your own certificate: put it as `vaultx.crt` and `vaultx.key` in `/etc/vaultx/tls/`, and
  the script leaves it alone.
- The browser warns the first time ("connection is not private"): choose *Advanced* and *Proceed
  to ...*. To get rid of the warning, import `/etc/vaultx/tls/vaultx.crt` as a trusted certificate
  on your own PC.
- Port 80 stays for NPM: a request via a proxy (with `X-Forwarded-Proto` or `X-Forwarded-For`, NPM
  always sends those) simply passes, and nothing changes in NPM or in `vaultx.env`. If you open a
  page of the web app **directly** on `http://<IP>`, nginx sends you to `https://<IP>` on the same
  address, so your password never crosses the network unencrypted. The
  API, `/identity`, `/health`, `/icons` and `/notifications` never redirect (apps and health checks
  do not follow a redirect to a self-signed certificate), neither does a POST, and without a
  certificate nothing redirects. Signing in with a password works on `https://<IP>` right away;
  signing in via Authentik only when that address is in `VAULTX_EXTRA_ORIGINS` and is a redirect URI
  in Authentik (see [authentik.md](authentik.md)).
- The container does not set HSTS itself: the proxy in front does (NPM, SSL tab, see
  below, or ClusterForge centrally), so the browser gets only one. A browser ignores HSTS on an IP
  address and as long as it does not trust the certificate: emergency access on
  `https://<IP>/login?lokaal=1` therefore always keeps working.

### Headers and security.txt

The nginx on the container gives the web app a Content-Security-Policy, a `Permissions-Policy`
(camera, microphone, location, payment, USB and other features Vault-X never uses are off; passkeys
and the clipboard keep working), `X-Frame-Options` and `Referrer-Policy`. `/.well-known/security.txt`
(RFC 9116) says where to report a vulnerability: privately via GitHub, as in `SECURITY.md`. The
build recreates the file on every update, with `Expires` just under a year later. Your own
security.txt for your installation: put it in NPM on that path.

Compression (BREACH): the nginx on the container only compresses the static files
in `/assets/`, never the web app page or the API. Vault-X itself only compresses the end-to-end
encrypted lists (sync, items, notes); every other response gets `Cache-Control: no-store,
no-transform`, so a proxy in front (e.g. Cloudflare) does not compress it either. To compress
nothing for Vault-X in NPM as well, put `gzip off;` in the host's *Advanced*.

The service runs the migrations on every start (`ExecStartPre`), listens only on 127.0.0.1 and is
locked down with systemd hardening.

## 6. A reverse proxy in front (optional)

You can use Vault-X directly on `https://<IP>` (above), or put a reverse proxy with a real certificate
in front. With Nginx Proxy Manager, a new Proxy Host:

- Domain: `vaultx.example.com`
- Scheme `http`, Forward Hostname = IP of the container, port `80`
- SSL: Let's Encrypt certificate, Force SSL and HSTS on
- **Websockets Support** on: live sync for the Bitwarden apps
- **HTTP/2 Support** on: website icons never hold up the rest of the page

Do **not** put Authentik forward auth (outpost) in front of Vault-X itself: Vault-X does the OIDC
sign-in itself, and forward auth would also block Authentik's back-channel logout to
`/auth/backchannel-logout`.

## 7. First administrator, nightly backup and updates

```bash
# First administrator (asks for a password)
set -a; . /etc/vaultx/vaultx.env; set +a
cd /opt/vaultx/backend && /opt/vaultx/venv/bin/python -m app.cli create-user --username admin --email you@example.com --admin

# Nightly backup timer and one-click updates: update.sh installs and enables them
/opt/vaultx/deploy/debian/update.sh
```

Without this step there is no account to sign in with (unless you use Authentik), no nightly backup
and no one-click update.

Sign in the first time on `https://<IP>` of the container and set up the second step there. On the
domain name a password without a second step is refused; see
[First sign-in](install.md#first-sign-in-on-a-domain-name-or-a-public-server).

## Updating

After running `update.sh` once, it also works with one click: Admin > **About & updates** >
*Update to vX.Y.Z* (backup, update, health check and automatic rollback if it goes wrong; see
[over-updates.md](over-updates.md)).

```bash
/opt/vaultx/deploy/debian/update.sh                          # update the current branch
/opt/vaultx/deploy/debian/update.sh main                     # or: switch from another branch to main
```

The script copies `/etc/vaultx/vaultx.env` to `/var/backups/vaultx`, fetches the code, installs the
Python packages, builds the frontend, stops Vault-X, backs up the database in the same folder, refreshes the systemd unit and
the nginx site (the previous version stays next to the file as `.bak-<time>`; if `nginx -t` refuses
the new one, it restores the old one), starts Vault-X (which migrates the database) and waits until
`/health/ready` answers. If that fails, it shows the log and how to roll back (see
[backup.md](backup.md)).

If the Python install, the frontend build or `nginx -t` fails, the script restores the previous code
and packages itself; Vault-X and the previous UI keep running. The frontend is built in a separate
folder and only swapped in afterwards. The script also refreshes the nightly backup timer and
enables it.

Which proxy may pass on the real client IP is set in `/etc/vaultx/nginx-realip.conf`. The script
creates that file once (with all private addresses) and never overwrites it afterwards. Put only the
IP of your NPM host in it, so nobody on your LAN can bypass the login rate limit or put a fake IP in
the audit log with a forged `X-Forwarded-For`:

```bash
# replace 192.168.1.244 with the IP of your NPM host
echo 'set_real_ip_from 192.168.1.244;' > /etc/vaultx/nginx-realip.conf
nginx -t && systemctl reload nginx
```

If you changed something else in `/etc/nginx/sites-available/vaultx` yourself, put it back into the
new version after updating; the old file is next to it as `.bak-<time>`.

## Backup

See [backup.md](backup.md): a systemd timer makes a `pg_dump` and a copy of the configuration every
night.
