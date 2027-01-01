# Vault-X documentation

New? Start with [getting-started.md](getting-started.md). All features at a glance: [functies.md](functies.md).
What each version brought: [../CHANGELOG.md](../CHANGELOG.md). Building and developing yourself:
[ontwikkelen.md](ontwikkelen.md).

## Documentation site (English and Dutch)

The pages below make up the site https://docs.jbogaert.be/vaultx/ (`mkdocs.yml`; the in-depth guides
further down this page are not on the site). English in `page.md`, Dutch in `page.nl.md`. The
install scripts [install.sh](install.sh) (Linux) and [install.ps1](install.ps1) (Windows) are on the
site next to the pages, for the commands
`curl -fsSL https://docs.jbogaert.be/vaultx/install.sh | bash` and
`irm https://docs.jbogaert.be/vaultx/install.ps1 | iex`.

| Page | Dutch | About |
|--------|------------|----------|
| [index.md](index.md) | [index.nl.md](index.nl.md) | Home page |
| [install.md](install.md) | [install.nl.md](install.nl.md) | One-line install, requirements, options, Docker Compose by hand |
| [getting-started.md](getting-started.md) | [getting-started.nl.md](getting-started.nl.md) | For whoever gets an account: activating the vault, the browser extension or a Bitwarden app, two-step verification, emergency access, finding your way |
| [configuration.md](configuration.md) | [configuration.nl.md](configuration.nl.md) | Configuration |
| [extension.md](extension.md) | [extension.nl.md](extension.nl.md) | The Vault-X Invuller browser extension: install, set up, what it does (short; in depth in [invuller.md](invuller.md)) |
| [sso.md](sso.md) | [sso.nl.md](sso.nl.md) | SSO with Authentik: signing in to Vault-X, the API, SSO overview, My apps (short; in depth in [authentik.md](authentik.md) and [sso-beheer.md](sso-beheer.md)) |
| [backups.md](backups.md) | [backups.nl.md](backups.nl.md) | Backup and restore (short; in depth in [backup.md](backup.md)) |
| [updating.md](updating.md) | [updating.nl.md](updating.nl.md) | Updating per kind of installation |
| [faq.md](faq.md) | [faq.nl.md](faq.nl.md) | Frequently asked questions |
| [privacy.md](privacy.md) | [privacy.nl.md](privacy.nl.md) | Privacy: no telemetry, outgoing connections |
| [security.md](security.md) | [security.nl.md](security.nl.md) | Security and reporting vulnerabilities |

## For users

| Guide | About |
|-------------|----------|
| [bitwarden.md](bitwarden.md) | The vault: Bitwarden apps, web vault, shared vaults, Sends, emergency access, import, limitations |
| [bitwarden-gsm.md](bitwarden-gsm.md) | The Bitwarden app on your phone: signing in, second step, passkeys, syncing, push notifications (plugin `push`), signing in via Authentik (plugin `bitwarden-sso`) |
| [sleutelrotatie.md](sleutelrotatie.md) | Replacing the key of your vault (plugin `sleutelrotatie`): what happens, backup and undo |
| [invuller.md](invuller.md) | Vault-X Invuller: the own browser extension that fills in everywhere |
| [invuller-store.md](invuller-store.md) | Putting the Invuller in the Chrome Web Store and Edge Add-ons, so Chrome and Edge update it themselves |
| [ssh-kluis.md](ssh-kluis.md) | SSH keys in the vault: create, paste, link to the server's login |
| [vaultx-profiel.md](vaultx-profiel.md) | Vault-X profile: syncing bookmarks and Invuller settings between browsers, policies |
| [notes.md](notes.md) | Encrypted notes, like Obsidian |
| [obsidian.md](obsidian.md) | Obsidian with all its plugins on your Vault-X notes (plugin Vault-X Sync) |
| [configs-kluis.md](configs-kluis.md) | Configs, scripts and templates in their own encrypted vault: folders, versions, search, import/export |
| [app-geheimen.md](app-geheimen.md) | App secrets (plugin `app-geheimen`): servers, containers and scripts read their secrets with a token per machine; design and threat model |
| [links.md](links.md) | Saving and archiving links, like Linkwarden |
| [app.md](app.md) | Installing Vault-X as an app on phone and PC, and sharing from your phone to Links (plugin `app-installeren`) |
| [toegang.md](toegang.md) | My apps and the access matrix: who can get in where |
| [dashboard-api.md](dashboard-api.md) | Read API with a personal key, for your dashboard |

## Sign-in and accounts

| Guide | About |
|-------------|----------|
| [authentik.md](authentik.md) | Connecting Authentik (OIDC) and opening the vault with Authentik |
| [integraties.md](integraties.md) | Setting up the Authentik API, ntfy and HIBP in Vault-X itself (without env file) |
| [over-updates.md](over-updates.md) | Admin > About & updates: version, releases, ClusterForge steps, self-update with live output, backup, health check and rollback, supporting Vault-X |
| [crashrapporten.md](crashrapporten.md) | Crash reports (plugin `crashrapporten`): collecting, exporting and reporting server and web interface errors on GitHub |
| [i18n.md](i18n.md) | Languages: translation files, language per user, default language per installation, adding a language |
| [releasing.md](releasing.md) | Publishing a release: version, release notes, GHCR images, install scripts, documentation site |
| [ntfy.md](ntfy.md) | Notifications to your phone via ntfy: what Vault-X reports and what ClusterForge, problem ID, priority table, Resolved |
| [verloopoverzicht.md](verloopoverzicht.md) | Everything that expires (certificates, tokens, API keys, vault items) and reminders via ntfy |
| [accounts.md](accounts.md) | Regular accounts with a Vault-X password, account recovery |
| [passkeys.md](passkeys.md) | Passkeys and security keys: the four kinds side by side (second step of sign-in and of the vault, unlocking the vault, passkeys for other sites) |
| [lan-login.md](lan-login.md) | Only Authentik from outside, password and LDAP login on the LAN |
| [header-login.md](header-login.md) | Signing in via a header behind Authentik |
| [runbook-ldap-login.md](runbook-ldap-login.md) | Runbook: LDAP login no longer works |
| [runbook-authentik-plat.md](runbook-authentik-plat.md) | Runbook: Authentik is down |
| [runbook-herstel-media.md](runbook-herstel-media.md) | Runbook: fully restoring Vault-X from HomeCloud-X |
| [runbook-server-overgenomen.md](runbook-server-overgenomen.md) | Runbook: has the server been compromised? |

## Homelab: NPM and Authentik

| Guide | About |
|-------------|----------|
| [npm.md](npm.md) | Connecting NPM, catalog, setting Authentik protection |
| [npm-beheer.md](npm-beheer.md) | Managing NPM fully: hosts, certificates, access lists, streams |
| [publish.md](publish.md) | Publishing an app in one step |
| [autologin.md](autologin.md) | Automatic sign-in via an OIDC provider in Authentik |
| [sso-migratie.md](sso-migratie.md) | Moving the homelab to Authentik app by app, with a break-glass account |
| [sso-beheer.md](sso-beheer.md) | Menu SSO: overview with the real state from Authentik, changes, autofill account and emergency login |
| [sso-plugins.md](sso-plugins.md) | Keeping track of your own SSO scripts per app (OPNsense button) and rolling them out via SSH |
| [ldap-outpost.md](ldap-outpost.md) | Authentik LDAP outpost for apps without OIDC |
| [teams-authentik.md](teams-authentik.md) | Teams as groups in Authentik |
| [netwerkwissel.md](netwerkwissel.md) | Moving NPM forwards to a new subnet in one go |
| [bewaking.md](bewaking.md) | Reachability, certificates, `doctor`, health and metrics |

## Installing and operating

| Guide | About |
|-------------|----------|
| [plugins.md](plugins.md) | Turning parts of Vault-X on or off (Settings > Plugins), with screenshot |
| [media-sync.md](media-sync.md) | Encrypted snapshot of vaults and notes on HomeCloud-X: viewer, monitoring, restore |
| [clusterforge.md](clusterforge.md) | Vault-X on the cluster via ClusterForge: updating, nginx, problems |
| [debian-ct.md](debian-ct.md) | One Debian container without Docker |
| [backup.md](backup.md) | Backup, restore and `verify-backup` |
| [config-export.md](config-export.md) | Nightly export of the NPM and Authentik config |
| [audit.md](audit.md) | Audit log: search, export, retention, CSP violations |
| [wat-ziet-de-server.md](wat-ziet-de-server.md) | What is end-to-end encrypted, what Vault-X does read, and what ends up in ntfy notifications, logs, backups and other services |
| [afhankelijkheden.md](afhankelijkheden.md) | The weekly audit of Python and npm packages for known vulnerabilities |
| [vaultwarden-meldingen-2026.md](vaultwarden-meldingen-2026.md) | Vaultwarden's security advisories in 2026, each checked against Vault-X |
| [bitwarden-meldingen-2026.md](bitwarden-meldingen-2026.md) | Bitwarden's own security advisories (server, clients, CLI) in 2025 and 2026, plus clickjacking and a malicious server |
| [backlog.md](backlog.md) | The work list: what was built, per item, with the PR number |
| [contract/](contract/) | JSON schemas of `doctor --json`, `verify-backup --json` and the health endpoints |
