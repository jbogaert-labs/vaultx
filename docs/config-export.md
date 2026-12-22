# Config backup of NPM and Authentik

Every night Vault-X writes the config of NPM and Authentik away as JSON. If NPM breaks, or your
network changes (like the VLAN change of 19 October), you see how every proxy host, provider and
application was set up.

## What is in it

| Source | What |
|---|---|
| Every active NPM connection | proxy hosts (with forward address, locations and Advanced config), redirection hosts, 404 hosts, streams, access lists, certificates (name, domains, expiry date) |
| Authentik (if `VAULTX_AUTHENTIK_API_TOKEN` is set) | applications, OAuth2, proxy and LDAP providers, outposts, groups (without member list), bindings |

**Never in it:** private keys of certificates, client secrets, passwords (also those of access lists),
tokens and DNS credentials. Vault-X leaves out every field with such a name, at any depth. Whoever
restores something fills those in again.

## Where and when

- Every day from `VAULTX_CONFIG_EXPORT_HOUR` (3 o'clock by default, server time), so before the
  nightly database dump. With several nodes only one node makes the export.
- The export is in the database (table `config_exports`), so the database dump takes it along.
  Vault-X keeps the last `VAULTX_CONFIG_EXPORT_KEEP` (30 by default).
- If a nightly export fails (completely or partly), the dashboard shows a warning.
- Turn it off: `VAULTX_CONFIG_EXPORT_ENABLED=false`.

## View and download

*Config backup* in the menu (only for instance administrators): the list with what is in each
export, the button **Export now**, and per export **Download** (a JSON file). Creating and downloading
are in the audit log (`config_export.*`).

On the server, e.g. just before a network change:

```bash
set -a; . /etc/vaultx/vaultx.env; set +a
cd /opt/vaultx/backend
/opt/vaultx/venv/bin/python -m app.cli export-config --out /root/config-before-change.json
```

The file gets permissions 600.

## Restore

Vault-X does not restore an export itself. Use it as a reference:

- Recreate a proxy host: copy `domain_names`, `forward_host`, `forward_port`, `forward_scheme`, the
  check boxes and `advanced_config` into NPM (or through *Manage NPM* in Vault-X).
- An Authentik provider: copy the redirect URIs, flows and the application with its bindings. Fill in
  the client secret and certificates again.
- After a network change: search the JSON for the old subnet (e.g. `192.168.0.`) to see which hosts
  you have to change.
