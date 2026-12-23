# Configuration

Almost everything is set in Vault-X itself, so you rarely edit files:

- **Settings > Integrations**: Authentik API, login via Authentik, ntfy notifications, Have I Been
  Pwned, Bitwarden push relay, sync with HomeCloud-X, *About & updates* (releases URL, documentation,
  GitHub Sponsors, Buy me a coffee) and the **default language**. Values are stored encrypted in
  the database and win over environment variables.
- **Settings > Plugins**: switch features on or off. A plugin that is off disappears from the menu
  and does nothing.
- **Your language**: under your name in the menu (English, Nederlands). Users who did not choose
  get the default language of the installation.
- **Dark or light**: also under your name. Without a choice Vault-X follows the system. The choice goes with
  your account to every browser.
- **House style** (administrators): an accent colour, a background and a logo for everyone. The colour applies
  to buttons, links and what is selected; for links and borders Vault-X adjusts a colour that is too light or
  too dark, so it stays readable in dark and in light. The background fills the screen behind the content, and
  you can switch it off without losing the image. PNG, JPEG or WebP, a logo up to 1 MB and a background up to
  5 MB; SVG is refused because it can contain script. The images are in the database, so they are in the
  database backup and the same on every node of a cluster. The login page shows them too, so anyone who can
  open that page can see them. Without a house style everything looks as it always did.

## Environment variables (`.env`)

Only what is needed to start:

| Variable | Meaning |
|----------|---------|
| `VAULTX_PUBLIC_URL` | Address users open, e.g. `https://vault.example.com` |
| `VAULTX_SECRET_KEY` | At least 32 random characters; encrypts stored settings. Back it up. |
| `VAULTX_DATABASE_URL` | PostgreSQL (set by the compose file) |
| `VAULTX_COOKIE_SECURE` | `true` behind HTTPS |
| `VAULTX_DEFAULT_LOCALE` | `en` or `nl` |
| `VAULTX_OIDC_ISSUER`, `VAULTX_OIDC_CLIENT_ID`, `VAULTX_OIDC_CLIENT_SECRET` | Optional: login via Authentik |

No outbound internet from the server? Set `VAULTX_VAULT_ICONS=false`. Behind Nginx Proxy Manager, tick
**HTTP/2 Support** on the proxy host.

The full list with explanations is in `deploy/debian/vaultx.env.example` and `docker/env.example`.
