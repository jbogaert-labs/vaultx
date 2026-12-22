# Setting up integrations in Vault-X itself

Vault-X can be set up standalone: an instance administrator sets the connections to other services in
the web interface, without an env file and without ClusterForge. Menu on the left: **Integrations**
(`/instellingen/integraties`).

| Group | Settings | Env variable (fallback) |
|-------|--------------|--------------------------|
| Authentik API | URL, API token, public URL, verify TLS | `VAULTX_AUTHENTIK_API_URL`, `VAULTX_AUTHENTIK_API_TOKEN`, `VAULTX_AUTHENTIK_PUBLIC_URL`, `VAULTX_AUTHENTIK_VERIFY_TLS` |
| Notifications (ntfy) | server, access token, topic, minimum priority, notification on a full export, also report infrastructure | `NTFY_URL`, `NTFY_TOKEN`, `NTFY_TOPIC` (or `VAULTX_NTFY_*`), `VAULTX_NTFY_MIN_PRIORITY`, `VAULTX_NTFY_EXPORTS`, `VAULTX_NTFY_INFRA`; see [ntfy.md](ntfy.md) |
| Have I Been Pwned | look up leaked passwords on/off | `VAULTX_HIBP_ENABLED` |
| Push notifications on phones (Bitwarden relay) | region, installation id and key; only with the plugin *Push notifications on phones* (off by default) | `VAULTX_PUSH_REGION`, `VAULTX_PUSH_INSTALLATION_ID`, `VAULTX_PUSH_INSTALLATION_KEY`; see [bitwarden-gsm.md](bitwarden-gsm.md#push-notifications-plugin-push) |

**Nginx Proxy Manager** is on this page too: the existing connections with their status and a button
*Test connection*, and a form to connect NPM (and fill the catalog at once), also with *Test
connection* before you save. Use a separate NPM account without two-step verification for it
([npm.md](npm.md#1-an-npm-account-for-vault-x)). The password is stored encrypted in the database.
ClusterForge and dashboards use an API key from your account page.

## How it works

- **Precedence**: a value you save here wins over the env variable. *Clear* removes it; then the env
  variable (or the default) applies again. Every field shows where the value comes from: *set in
  Vault-X*, *from env variable* or *not set*.
- **Encrypted**: the values are in the table `integration_settings`, encrypted with AES-GCM and a key
  derived from `VAULTX_SECRET_KEY`. Every node needs the same `VAULTX_SECRET_KEY` (that was already
  the case for the NPM passwords).
- **Secrets never come back**: the page only shows a token as *set* with the last 4 characters.
  Leaving it empty when saving = unchanged.
- **All nodes**: the node you save on uses the value at once; the other nodes read the table again
  within 15 seconds (`VAULTX_INTEGRATION_REFRESH_SECONDS`).
- **Audit log**: `integration.updated` with which settings changed, never the values.
- **Never endless loading**: every test button (Authentik, ntfy, NPM, the LDAP bind, the push relay)
  gives up after 10 seconds with a clear error, e.g. *No connection to https://authentik.example.com
  (timeout after 10 s)*. If you get that, the Vault-X node does not reach that address (DNS, firewall,
  NPM in front): test from the node with `curl -sS -m 10 <url>/api/v3/root/config/`.
- **Testing**: *Test connection* (Authentik: token valid, outposts readable, version; push relay:
  Bitwarden accepts the installation id and key) and *Send test notification* (ntfy) use what is in
  the form, or else the saved value. So you test a new token before you save it. A saved key only goes
  along with the saved installation id and region.

## Creating an Authentik API token

1. In Authentik: a service account with only the permissions Vault-X uses. Fastest with the blueprint
   `deploy/authentik/vaultx-rechten.yaml` (roles, group and service account `vaultx-serviceaccount`,
   see [toegang.md](toegang.md#vault-x-permissions-in-authentik)); the permissions per feature are in
   a table there. No superuser token.
2. *Directory > Tokens and App passwords* > *Create* > intent **API**, user the service account. Copy
   the key.
3. In Vault-X: *Integrations* > *Authentik API* > URL (e.g. `https://authentik.example.com`) and the
   token > *Test connection* > *Save*.

Logging in with Authentik (OIDC: issuer, client ID and secret) is separate from this and stays in the
env variables `VAULTX_OIDC_*`.
