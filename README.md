<p align="center">
  <img src="docs/assets/logo.svg" alt="Vault-X" width="96">
</p>

<h1 align="center">Vault-X</h1>

<p align="center">
  <b>A self-hosted password vault that works with the official Bitwarden apps, plus encrypted notes and an SSO overview for your homelab.</b><br>
  English · <a href="README.nl.md">Nederlands</a>
</p>

<p align="center">
  <a href="https://github.com/jbogaert-labs/vaultx/releases"><img src="https://img.shields.io/github/v/release/jbogaert-labs/vaultx?include_prereleases" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/jbogaert-labs/vaultx" alt="License"></a>
  <!-- Activated after the security test round:
  <a href="https://scorecard.dev/viewer/?uri=github.com/jbogaert-labs/vaultx"><img src="https://api.scorecard.dev/projects/github.com/jbogaert-labs/vaultx/badge" alt="OpenSSF Scorecard"></a>
  <a href="https://github.com/jbogaert-labs/vaultx/actions/workflows/codeql.yml"><img src="https://github.com/jbogaert-labs/vaultx/actions/workflows/codeql.yml/badge.svg" alt="CodeQL"></a>
  <a href="https://www.bestpractices.dev/projects/PROJECT_ID"><img src="https://www.bestpractices.dev/projects/PROJECT_ID/badge" alt="OpenSSF Best Practices"></a>
  -->
</p>

<p align="center">
  <a href="https://docs.jbogaert.be/vaultx/"><b>📖 Documentation</b></a> ·
  <a href="https://github.com/jbogaert-labs/vaultx/issues">💬 Questions &amp; ideas</a> ·
  <a href="https://github.com/sponsors/Jonasz1996">💖 Sponsor</a> ·
  <a href="https://buymeacoffee.com/jbogaertlabs">☕ Buy me a coffee</a>
</p>

<p align="center">
  <img src="docs/assets/screenshots/en/dashboard.png" alt="Vault-X dashboard" width="900">
</p>

<details>
<summary>More screenshots</summary>

| | |
|---|---|
| ![My apps](docs/assets/screenshots/en/my-apps.png) | ![Vault](docs/assets/screenshots/en/vault.png) |
| ![SSO overview](docs/assets/screenshots/en/sso-overview.png) | ![Browser extensions](docs/assets/screenshots/en/browser-extensions.png) |

</details>

> [!WARNING]
> **Early stage.** Vault-X runs my own homelab every day, but it is young software and has not had an external security audit.
> Keep an export of your vault, and expect breaking changes before v1.0. Plugins marked *Experimental* may change or disappear.

## Key features

- **Password vault** with organisations, teams and shared vaults, TOTP codes and a full audit log.
- **Browser autofill** with the Vault-X extension. Chromium: load unpacked in Developer mode. Regular Firefox: temporary add-on only, until you upload a Mozilla-signed build. The official Bitwarden extension works in every browser.
- **Bitwarden-compatible API**: use the official Bitwarden apps and browser extensions, tested with the official `bw` CLI. *(Vault-X is not affiliated with Bitwarden.)*
- **Notes and configs vault**: encrypted notes with lock, plus a CLI and an Obsidian plugin to sync them.
- **SSO overview**: one page with all your apps, which account you use where, and autofill for apps without SSO. Works with Authentik (OIDC, SAML, LDAP, forward auth with Nginx Proxy Manager) but never depends on it.
- **Local login always works**: e-mail, master password and a second factor keep working when your SSO provider or reverse proxy is down. SSO is an extra, never a replacement.
- **Links and catalogue**: bookmarks and an app catalogue for your services.
- **Plugins**, English and Dutch interface, and built-in **About & updates** (one-click self-update on Debian/LXC; with Docker, run the install command again).

## Quick start

**Linux** (Debian, Ubuntu, Proxmox LXC, … with or without Docker installed):
```bash
curl -fsSL https://docs.jbogaert.be/vaultx/install.sh | bash
```

**Windows** (PowerShell, Docker Desktop):
```powershell
irm https://docs.jbogaert.be/vaultx/install.ps1 | iex
```

On a minimal Debian: `apt install curl` first; as root, leave out sudo.
The installer offers HTTPS with a self-signed certificate; the Bitwarden apps and passkeys need HTTPS.

The script checks your system, offers to install Docker, creates a `.env` with random secrets and starts Vault-X.
Running the same command again updates it; your `.env` is never overwritten.
On Linux the script then asks for the first admin account and prints the URL to open. On Windows it prints the command to create it.
On a domain name or a public server, sign in once on the local address first to set up the second step: see [First sign-in](https://docs.jbogaert.be/vaultx/install/#first-sign-in-on-a-domain-name-or-a-public-server).

On a phone, use the official Bitwarden app. The web interface is built for a computer screen.

## Requirements

| | Minimum (without optional parts) | Recommended (with everything) |
|---|---|---|
| What you can do | The vault for the Bitwarden apps and the Vault-X extension, the web vault, local login with a second factor; every plugin off | Every plugin on, with real data: Links (readable copies, files, RSS), notes with attachments, Send with files, Authentik and NPM automation, the nightly backup check |
| CPU | 1 core, 64-bit: amd64 (x86-64) or arm64 | 2 cores |
| RAM | 1 GB; Windows with Docker Desktop: 4 GB | 2 GB; Windows: 8 GB |
| Disk | 2 GB free | 10 GB, and more as attachments, Links files and backups grow |
| Software | Linux: Docker Engine with Docker Compose v2 (the installer can install Docker). Windows 10 or 11 (64-bit): Docker Desktop | the current Docker Engine; Windows: Docker Desktop with WSL 2 |
| Proxmox LXC | unprivileged, with nesting and keyctl enabled | |
| Network | HTTPS, via the installer or your own reverse proxy (required for the browser extension, the Bitwarden apps and passkeys) | |

Measured on v0.9.7 with 2,000 vault items, 2,000 notes and 150 users: about 0.4 GB of memory in total (Vault-X 230 MB, PostgreSQL 170 MB, nginx 10 MB). A fresh Docker install uses 231 MB after 10 minutes. Building from the source code (when the images cannot be downloaded) temporarily needs about 2 GB of free memory and 6 GB of free disk space. Details: [Installation](https://docs.jbogaert.be/vaultx/install/#requirements).

## Other ways to install

- **Docker Compose by hand**: download [`compose.yaml`](compose.yaml), create a `.env` next to it with your secrets, `docker compose up -d`. See [Installation](https://docs.jbogaert.be/vaultx/install/#docker-compose-by-hand).
- **Debian / LXC without Docker**: Vault-X with systemd and nginx, updated with one click in About & updates. See [Installation](https://docs.jbogaert.be/vaultx/install/#debian-lxc-without-docker).
- **High availability with ClusterForge**: install Vault-X as an app on a 3-node ClusterForge cluster (PostgreSQL with automatic failover, shared VIP, nightly backups). See [ClusterForge](https://github.com/jbogaert-labs/clusterforge).

## Documentation

[Installation](https://docs.jbogaert.be/vaultx/install/) ·
[Configuration](https://docs.jbogaert.be/vaultx/configuration/) ·
[Browser extension](https://docs.jbogaert.be/vaultx/extension/) ·
[SSO with Authentik](https://docs.jbogaert.be/vaultx/sso/) ·
[Updating](https://docs.jbogaert.be/vaultx/updating/) ·
[Security](https://docs.jbogaert.be/vaultx/security/)

## Security

Found a vulnerability? Please **do not** open a public issue. Report it privately as described in [SECURITY.md](SECURITY.md).

## Support the project

Vault-X is free. If it helps you, you can [💖 sponsor me on GitHub](https://github.com/sponsors/Jonasz1996) or [☕ buy me a coffee](https://buymeacoffee.com/jbogaertlabs). It keeps the updates coming.

## About this project

Built by a sysadmin as a homelab hobby, developed with the help of AI (Claude) and tested daily on a multi-node Proxmox cluster.
The code is largely "vibe-coded" with Claude: I design, test and run it, the AI writes most of the code. Review it like you would any young project before trusting it with important data.

## License

[GNU AGPL-3.0](LICENSE), also for the browser extension, the Obsidian plugin and the CLIs. You may use, change and share it; if you offer a modified version as a service, you must share your changes too.
