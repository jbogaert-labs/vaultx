# Installation

## Install in one line

**Linux** (Debian, Ubuntu, Fedora, ... on amd64 or arm64):

```bash
curl -fsSL https://docs.jbogaert.be/vaultx/install.sh | bash
```

**Windows** (PowerShell, with Docker Desktop):

```powershell
irm https://docs.jbogaert.be/vaultx/install.ps1 | iex
```

On a minimal Debian: `apt install curl` first; as root, leave out sudo.

The installer offers HTTPS with a self-signed certificate; the Bitwarden apps and passkeys need HTTPS.

On Linux the script then asks for the first admin account and prints the URL to open. On Windows it
prints the command to create it.

On a phone, use the official Bitwarden app. The web interface is built for a computer screen.

Run the same command again to **update**: it fetches the newest `compose.yaml` and images and keeps
your settings.

What the installer (v2) does:

1. It shows this machine next to the minimum and recommended [requirements](#requirements) (CPU
   cores, memory, free disk space) and stops below the minimum.
2. Linux: when Docker is missing, it asks to install it with the official script from
   [get.docker.com](https://get.docker.com) (`NONINTERACTIVE=1` installs it without asking).
   Windows: when Docker Desktop is missing, it offers `winget install -e --id Docker.DockerDesktop`;
   start Docker Desktop and run the command again. It also tells you when Docker is not running.
3. It checks that Docker Compose v2 (or newer) is there.
4. New install: it checks that the ports are free (8080 for http, 8443 for https) and lets you
   choose another one when a port is already in use.
5. New install (Linux): it asks to serve Vault-X over **HTTPS with a self-signed certificate** made
   with openssl (it offers to install openssl when it is missing). See [HTTPS](#https).
6. It downloads [`compose.yaml`](https://github.com/jbogaert-labs/vaultx/blob/main/compose.yaml)
   from the repository to `/opt/vaultx` (Windows: `%USERPROFILE%\vaultx`).
7. It creates `.env` next to it with random secrets (Linux: mode 600). An existing `.env` is
   **never overwritten**.
8. It runs `docker compose pull` and `docker compose up -d`: PostgreSQL, the database migrations,
   the backend and the web interface. When the Vault-X images cannot be downloaded, it
   [builds them from the source code](#building-from-the-source-code) instead.
9. Linux: it asks to create the first **admin account** (username, email address, password twice).
   When you update, it asks whether to create an admin account or reset the password of one.

To create an admin account or reset a password later, without updating:

```bash
curl -fsSL https://docs.jbogaert.be/vaultx/install.sh | bash -s -- --reset-admin
```

By hand, in the install directory (it asks for the password):

```bash
cd /opt/vaultx && sudo docker compose exec backend python -m app.cli create-user --username admin --email you@example.com --admin
cd /opt/vaultx && sudo docker compose exec backend python -m app.cli set-password admin
```

!!! tip "Read it first"
    You can read the scripts before you run them:
    [install.sh](https://github.com/jbogaert-labs/vaultx/blob/main/docs/install.sh) and
    [install.ps1](https://github.com/jbogaert-labs/vaultx/blob/main/docs/install.ps1).

## Requirements

| | Without optional parts (minimum) | With everything (recommended) |
|---|---|---|
| What you can do | The vault for the Bitwarden apps and Vault-X Invuller, the web vault, local login with a second factor; every plugin off | Every plugin on, with real data: Links (readable copies, files, RSS), notes with attachments, Send with files, Authentik and NPM automation, the nightly backup check |
| CPU | 1 core, 64-bit: amd64 (x86-64) or arm64 | 2 cores |
| Memory (RAM) | 1 GB; Windows with Docker Desktop: 4 GB | 2 GB; Windows: 8 GB |
| Free disk space | 2 GB | 10 GB, and more as attachments, Links files and backups grow |
| Software, Linux | Docker Engine with Docker Compose v2 (the installer can install Docker) | the current Docker Engine |
| Proxmox LXC | unprivileged, with nesting and keyctl enabled | the same |
| Software, Windows | Windows 10 or 11 (64-bit) with Docker Desktop (the installer offers it via winget) | Docker Desktop with the WSL 2 backend |

Vault-X has no optional containers: plugins run in the backend, so "with everything" mainly needs
more disk space, and a bit more memory and CPU for the background jobs.

- **First installation from the source code** (when the images cannot be downloaded): building
  Vault-X temporarily needs about 2 GB of free memory and 6 GB of free disk space.
- **Cluster** (ClusterForge, 3 nodes): per node about the same as one machine, plus 150 to 250 MB
  for PostgreSQL with Patroni.

Measured on v0.9.7 with 2,000 vault items, 2,000 notes and 150 users: about 0.4 GB of memory in total
(Vault-X 230 MB, PostgreSQL 170 MB, nginx 10 MB). A fresh Docker install uses 231 MB after 10 minutes.

The installer stops below the left column (the minimum) and warns below the right column (with
everything). To install anyway, set `VAULTX_SKIP_CHECKS=1`, for example
`curl -fsSL https://docs.jbogaert.be/vaultx/install.sh | VAULTX_SKIP_CHECKS=1 bash`.

## Options

Environment variables, all optional. The port and the address only count for a new installation;
after that, change them in `.env`.

| Variable | Default | What |
|---|---|---|
| `VAULTX_DIR` | `/opt/vaultx` (Windows: `%USERPROFILE%\vaultx`) | Install directory |
| `VAULTX_HTTP_PORT` | `8080` | Port of the web interface over http |
| `VAULTX_HTTPS_PORT` | `8443` | Port over https, when HTTPS is set up (Linux) |
| `VAULTX_HTTPS` | asks | `1`: set up HTTPS without asking; `0`: do not (Linux) |
| `VAULTX_TLS_NAMES` | | Extra host names or IP addresses for the certificate, comma separated (Linux) |
| `VAULTX_PUBLIC_URL` | `http(s)://<this host>:<port>` (Windows: `http://localhost:<port>`) | Address people use to open Vault-X |
| `VAULTX_ADMIN_USER`, `VAULTX_ADMIN_EMAIL`, `VAULTX_ADMIN_PASSWORD` | | Create this admin account without asking, on a new install (Linux) |
| `NONINTERACTIVE` | | `1`: no questions: install Docker when it is missing, take the next free port, set up HTTPS unless `VAULTX_HTTPS=0` (Linux) |
| `VAULTX_SKIP_CHECKS` | | `1`: continue below the minimum requirements |
| `VAULTX_VERSION` | `latest` | Image version in a new `.env`, e.g. `v0.9.0` to stay on one release |
| `VAULTX_BUILD` | `auto` | `auto`: build the images from the source code when they cannot be downloaded; `always`: build without downloading them first; `never`: stop instead |
| `VAULTX_REPO`, `VAULTX_BRANCH` | `jbogaert-labs/vaultx`, `main` | Repository and branch of `compose.yaml` and of the source code for a build |

Arguments (Linux), after `bash -s --`, for example
`curl -fsSL https://docs.jbogaert.be/vaultx/install.sh | bash -s -- --https`:

| Argument | What |
|---|---|
| `--reset-admin` | Only create an admin account or reset a password, then stop |
| `--https` | Set up HTTPS without asking, also on an existing install |
| `--no-https` | Do not set up HTTPS and do not ask |
| `--renew-cert` | Make a new self-signed certificate, for example after a new IP address |
| `--yes` | Answer every question with its default (same as `NONINTERACTIVE=1`) |

Example: `curl -fsSL https://docs.jbogaert.be/vaultx/install.sh | VAULTX_HTTP_PORT=8081 bash`.
In PowerShell: `$env:VAULTX_HTTP_PORT = "8081"; irm https://docs.jbogaert.be/vaultx/install.ps1 | iex`.

## Building from the source code

When the images cannot be downloaded (before the first published release, or without access to
`ghcr.io`), the installer builds them on your machine from the source code on GitHub: the release
tag of `VAULTX_VERSION`, or the branch `main` for `latest`. That takes a few minutes and needs
about 2 GB of free memory, 6 GB of free disk space and Docker Buildx (part of Docker Desktop and of the
packages from get.docker.com). Running the install command again builds the newest version again;
once the images can be downloaded, it uses those.

`VAULTX_BUILD=always` builds without trying to download the images, for example to try a branch:
`curl -fsSL https://docs.jbogaert.be/vaultx/install.sh | VAULTX_BUILD=always VAULTX_BRANCH=<branch> bash`.

## HTTPS

The Bitwarden apps, passkeys and the web vault need HTTPS. There are two ways:

- **Self-signed, by the installer** (Linux): answer yes to the HTTPS question, or run the install
  command with `bash -s -- --https` (also on an existing install). The installer makes a
  certificate with openssl in `/opt/vaultx/tls` (valid 10 years, for the host name, every IP address
  of the machine and `VAULTX_TLS_NAMES`) and adds a small nginx in `compose.override.yaml` that
  serves Vault-X on port 8443. It sets `VAULTX_PUBLIC_URL` to the https address and
  `VAULTX_COOKIE_SECURE=true`. The browser warns once about the certificate; the Bitwarden apps
  need it trusted on the device. Your own certificate: put `vaultx.crt` and `vaultx.key` in
  `/opt/vaultx/tls`; the installer keeps it. `--renew-cert` makes a new self-signed one.
  Port 8080 (http) keeps working, for example for a reverse proxy.
- **Your own reverse proxy** (for example Nginx Proxy Manager) with a real certificate: point it
  at port 8080, set `VAULTX_PUBLIC_URL=https://vault.example.com` and `VAULTX_COOKIE_SECURE=true`
  in `.env`, then run `docker compose up -d` in the install directory. Turn on HSTS in the proxy
  (Nginx Proxy Manager: tab SSL, *HSTS Enabled*). Vault-X itself sends the other security headers
  and serves `/.well-known/security.txt`.

## First sign-in on a domain name or a public server

On your home network (a private IP address, `localhost`, or a name ending in `.lan` or `.local`) the
password alone is enough the first time. On a domain name or a public IP address Vault-X always asks
for a second step after the password. A new account has none yet, so there the first sign-in says
*Username or password is incorrect*, also with the right password. Set the second step up first:

1. Sign in once on the local IP address, for example `https://192.168.1.10:8443`. On a rented server
   (VPS), open an SSH tunnel on your own computer and go to `https://localhost:8443`:

    ```bash
    ssh -L 8443:localhost:8443 <user>@<server>
    ```

    Without HTTPS from the installer use port 8080 and `http://localhost:8080`; on Debian without
    Docker `ssh -L 8443:localhost:443 <user>@<server>`.
2. Choose **Set up now** in the yellow bar and add an authenticator app.
3. From then on the domain name works too, with your password and the code.

## Docker Compose by hand

Download [`compose.yaml`](https://github.com/jbogaert-labs/vaultx/blob/main/compose.yaml) into a
directory and create `.env` next to it:

```dotenv
VAULTX_VERSION=latest
VAULTX_PUBLIC_URL=https://vault.example.com
POSTGRES_PASSWORD=<openssl rand -hex 24>
VAULTX_SECRET_KEY=<openssl rand -hex 32>
VAULTX_COOKIE_SECURE=true
```

and run `docker compose up -d`. In a checkout of the repository, `docker compose up -d --build`
builds the images from that checkout (with the same `.env` next to `compose.yaml`).

## Debian / LXC without Docker

See [docs/debian-ct.md](https://github.com/jbogaert-labs/vaultx/blob/main/docs/debian-ct.md) in
the repository: Vault-X in `/opt/vaultx` with systemd and nginx. After the first
`deploy/debian/update.sh` you can update with one click (see [Updating](updating.md)).

## Without Authentik

Vault-X works without Authentik: you log in with e-mail, master password and a second factor.
Authentik single sign-on, Nginx Proxy Manager and the other integrations can be added later under
*Settings > Integrations*.

## Uninstalling

Make a [backup](backups.md) first if you may want your vault back.

### Docker

!!! danger "All data is gone after this"
    `down -v` deletes the database with every vault, note and setting. Only a backup brings it back.

First stop Vault-X and remove its containers, data and images, and only then delete the folder
(`docker compose` needs the files in it). As root, leave out sudo:

```bash
cd /opt/vaultx && sudo docker compose down -v --rmi all
cd / && sudo rm -rf /opt/vaultx
```

Windows (PowerShell): `cd $HOME\vaultx; docker compose down -v --rmi all`, then
`cd $HOME; Remove-Item -Recurse -Force vaultx`. Docker itself stays installed.

### Debian without Docker

!!! danger "All data is gone after this"
    `dropdb` deletes the database with every vault, note and setting. Only a backup brings it back.

As root:

```bash
# Services and timers
systemctl disable --now vaultx.service vaultx-backup.timer vaultx-selfupdate.path
systemctl disable --now vaultx-verify-backup.timer vaultx-media-verify.timer 2>/dev/null   # only if you added them
rm -f /etc/systemd/system/vaultx*
systemctl daemon-reload

# nginx site
rm -f /etc/nginx/sites-enabled/vaultx /etc/nginx/sites-available/vaultx*
nginx -t && systemctl reload nginx

# Database and database user
runuser -u postgres -- dropdb vaultx
runuser -u postgres -- dropuser vaultx

# Program, configuration, working folders and system user
rm -rf /opt/vaultx /etc/vaultx /var/lib/vaultx /var/lib/vaultx-selfupdate
rm -f /var/lib/systemd/timers/stamp-vaultx-*
userdel vaultx
```

The backups in `/var/backups/vaultx` stay. They hold your vaults and the secret key: move them
somewhere safe, or delete them with `rm -rf /var/backups/vaultx`. nginx, PostgreSQL, Node and Python
stay installed too; remove them with `apt` if nothing else uses them.
