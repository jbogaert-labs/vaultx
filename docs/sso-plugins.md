# SSO plugins: own SSO scripts per app, rolled out over SSH

Some apps have no OIDC or LDAP login of their own that is good enough, or you want a
*Sign in with Authentik* button on them. For that you write a small script or plugin for the app.
Vault-X keeps track of them (a register with versions) and rolls them out over SSH (menu **SSO** > tab **SSO plugins**,
instance administrators only; plugin *SSO plugins* under *Settings > Plugins*).

The first plugin: **OPNsense: Sign in with Authentik button** (source:
`opnsense-authentik-sso`, installer `513c2be`). It adds a button to the OPNsense login page
through the SSO hook of the community edition: OIDC with PKCE as a *public client* (no client secret
on the firewall), links only explicitly to existing local users (`alex=root`), refuses
disabled users, and MFA happens in Authentik. **The regular login form stays.**

The second: **Home Assistant: Sign in with Authentik button (sso_login)**, the custom integration
`sso_login` 0.1.0 from HomeCloud-X. Vault-X does **not** roll that one out itself: see
[Home Assistant](#home-assistant-rollout-via-clusterforge) below.

## How a rollout works

1. **Add device**: name, SSH address, port, user (`root`), address of the web interface,
   `client_id` (slug of the app in Authentik), the mapping `authentik-user=local-user`
   and the required group (default `firewall-admins`). The issuer follows from Authentik under
   *Integrations*, or you fill it in yourself.
2. **Host key**: *Roll out…* > *Fetch host key*. Compare the fingerprint with the device's
   console (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`) and confirm. From then on
   Vault-X checks that key on every connection; if it changes, Vault-X refuses until you
   confirm it again.
3. **Authentik**: the dialog shows what the provider needs (client type *Public*, grant type
   *authorization_code*, redirect URI `https://<device>/authentik-sso/callback.php`, scopes) and
   the application (slug = `client_id`, binding on the group).
4. **SSH login**: type a password or paste a private key, and confirm that you get onto the device with a local (break-glass)
   account. If the device is linked to an app on the SSO migration page, the
   break-glass account must have been tested there.
5. Vault-X copies the plugin to `/root/vaultx-sso/<plugin>/`, runs
   `sh vaultx-install.sh install` (checks every file against `SHA256SUMS` and every PHP file
   with `php -l`, places the files, creates `/usr/local/etc/authentik-sso.json` only if it does
   not exist yet, and writes the bundle hash to `/usr/local/etc/authentik-sso.sha256` and the
   bundle's `SHA256SUMS` to `/usr/local/etc/authentik-sso.sha256sums`) and checks:
   - is the regular login form still there? If not, Vault-X removes the plugin again right away
     (status *error*, "rolled back");
   - does `/authentik-sso/login.php` redirect to Authentik? If not, the plugin stays
     (the regular login works) and you see what is wrong, usually the provider in Authentik.

The log of the last rollout is under *Log*; the audit keeps who rolled out what
(`sso_plugin.install`, `sso_plugin.uninstall`, `sso_plugin.host_key_confirmed`), with the hash of
the bundle (see below).

## Which bundle is on a device? (SHA-256)

Every bundle has one hash: the **SHA-256 of `SHA256SUMS`**, the file in the bundle with the
SHA-256 of every other file (`plugin.json`, `vaultx-install.sh`, `files/…`; not `config.json`,
which differs per device). That hash is the same for every device and does not depend on tar or gzip.
You see it:

- in the **register**: *bundle* with the first 12 characters of the hash (the full hash as a tooltip) and in
  `GET /api/v1/sso-plugins` (`bundle_sha256`);
- for every **device**, column *Version*: the bundle Vault-X last rolled out there
  (`installed_sha256`), with an arrow to the new one if they differ. *bundle unknown* = rolled out
  or registered before Vault-X kept the hash: roll out again to learn it;
- in the **audit** of every rollout: `bundle_sha256` (what Vault-X sent) and `installed_sha256` (what
  is on the device afterwards, empty after removal);
- **on the device**: `sh /root/vaultx-sso/opnsense-authentik/vaultx-install.sh status` shows
  `"sha256"`, and `sha256sum /root/vaultx-sso/opnsense-authentik/SHA256SUMS` (FreeBSD:
  `sha256 -q …`) gives the same hash.

The same version with another hash (the installer was changed without a new version) also puts the
device on *outdated*.

**Pinned in `plugin.json`.** `plugin.json` holds the hash of every other file of the plugin
under `"sha256"`. If a file differs (e.g. Vault-X code changed by hand on a node),
the register shows which file, and Vault-X rolls nothing out and does not hand out the bundle (422).
Removing from a device still works: that uses the installer that is already there. The installer
itself also refuses a bundle in which a file does not match `SHA256SUMS` (exit 3, nothing
changes), so also for a rollout by hand or by ClusterForge.

## Changed on the device?

`sh vaultx-install.sh status` compares every placed plugin file with
`/usr/local/etc/authentik-sso.sha256sums`, the `SHA256SUMS` of the bundle that was installed there
(`config.json` does not count: you may change it on the device). The JSON then has
`"checked": true` and `"changes"`, e.g.
`[{"path": "/usr/local/www/authentik-sso/login.php", "state": "gewijzigd"}]` (or `"ontbreekt"`, missing).
`"checked": false` = the plugin is not there, or was placed by an installer from before this
check: roll it out once more.

Vault-X knows after every contact with the device:

- **Inspect on the device…** (on the device row, SSH with password or key like a rollout):
  Vault-X copies the bundle to `/root/vaultx-sso/<plugin>/` and runs only `status`, plus the
  login page check. Nothing is installed. API:
  `POST /api/v1/sso-plugins/targets/<id>/inspect` (body: `password` or `private_key` + `passphrase`);
- every **rollout** (after `install`: everything should match);
- the **report from [`deploy/sso-plugin-install.sh`](../deploy/sso-plugin-install.sh)**: after every action
  the script passes on the device's state (see *Bundle for ClusterForge or by hand*).

What the device reports is shown on the device (*changed on the device* with the files, or
*files unchanged* with the date), in the audit (`sso_plugin.inspect`, `sso_plugin.report`, with
`changes`) and on the dashboard. With the *Notifications (ntfy)* plugin a problem
*SSO plugin changed on the device* (priority 3) is raised that stays open until the files match again
(*Resolved*), e.g. after rolling out again or *Remove from device*. The daily check has no SSH:
it shows and reports what the device said at the last contact.

## The SSH password or private key

You enter it for every rollout: a password, or a private key (OpenSSH or PEM format,
ed25519/ECDSA/RSA) with the passphrase if the key is encrypted. It only travels with that one
request to SSH and is never in the database, the audit, the log or an error message. Vault-X
only stores the address, the user and the confirmed host key. With a key Vault-X only tries
`publickey`; with a password only `password` and `keyboard-interactive`. Encrypted
OpenSSH keys need `bcrypt` (in `requirements.txt` through `asyncssh[bcrypt]`).

## Bundle for ClusterForge or by hand

The same files Vault-X rolls out over SSH, as a tar.gz (fixed timestamps: the same version
gives the same bytes). The SHA-256 of the download is in `X-VaultX-Bundle-SHA256`, the hash of the
bundle (see above, the same for every device) in `X-VaultX-Plugin-SHA256`:

```
curl -fsS -H "Authorization: Bearer vxk_..." -OJ https://<vaultx>/api/v1/sso-plugins/opnsense-authentik/bundle
curl -fsS -H "Authorization: Bearer vxk_..." -OJ https://<vaultx>/api/v1/sso-plugins/targets/<id>/bundle
```

The second one also contains `config.json` for that device (without secrets). On the device:
`tar xzf …tar.gz && sh opnsense-authentik/vaultx-install.sh install`. The API key must belong to an
instance administrator. In the web interface the *Download bundle* link is next to the register.

In one step, with a SHA-256 check (e.g. from ClusterForge, on the device as root):
[`deploy/sso-plugin-install.sh`](../deploy/sso-plugin-install.sh).

```
VAULTX_URL=https://<vaultx> VAULTX_API_KEY=vxk_... sh sso-plugin-install.sh <target-id> install
```

The script fetches that device's bundle, refuses on another hash or files outside the
plugin folder, replaces `/root/vaultx-sso/<plugin>/` and runs `vaultx-install.sh` (`install`, `status`
or `uninstall`). With `VAULTX_PLUGIN_SHA256=<bundle hash>` (from the register) you pin the
bundle itself: another bundle is then not rolled out. The API key reaches curl through a temporary file, not through the process list.

Then the script passes the device's state to Vault-X
(`POST /api/v1/sso-plugins/targets/<id>/report` with the JSON of `status`): version, bundle and
changed files. That way Vault-X also knows a device that ClusterForge rolls out, without SSH. Let
ClusterForge run `sh sso-plugin-install.sh <target-id> status` daily, for example, to see
changes on the device. `VAULTX_REPORT=0` skips the report; if it fails, the script
says so, but the action itself has happened.
A test (`test_clusterforge_style_install_from_bundle`) installs this way, with the same rules
as the SSH rollout: existing config stays, *uninstall* leaves the config in place.

## Status

| Status | Meaning |
|---|---|
| not rolled out yet | added, never installed |
| installed | the version from the register is on it and the button redirects to Authentik |
| outdated | an older version (or another bundle of the same version) than in the register is on it: *Update…* |
| error | installation, SSH or check failed (see the error message and the log) |
| removed | taken off the device; the config stays for a next time |

*Check* looks at the login page and the button without SSH (and without a password).

### Daily check

Every `VAULTX_SSO_PLUGINS_CHECK_HOURS` (default 24, `0` = off) one node checks all
rolled-out targets, just like the *Check* button: is the regular login form still there and does
the SSO button redirect to Authentik? Without SSH, so without a password. If the status changes (broken,
fixed again, newer version ready), then:

- an `sso_plugin.status` row goes into the audit;
- Vault-X sends an ntfy notification per device, with *Resolved* when it works again (plugin
  *Notifications (ntfy)*, [ntfy.md](ntfy.md));
- the dashboard shows a warning as long as a plugin is broken.

Files changed on the device stay a problem until they match again (see
*Changed on the device?*): the check does not look over SSH, but uses what the device last
reported.

If the *SSO plugins* plugin is off, the check is skipped.

## Removing

*Remove from device…* runs `sh vaultx-install.sh uninstall`: the button and the files go away,
`/usr/local/etc/authentik-sso.json` stays. The regular login works as before. You can also do it
by hand on the firewall: `sh /root/vaultx-sso/opnsense-authentik/vaultx-install.sh uninstall`.

## Adding or updating a plugin

A plugin is a folder in `backend/app/sso_plugins/<key>/` with:

- `plugin.json`: name, `version`, source, platform, files and paths;
- `vaultx-install.sh`: `install`, `status` (one line of JSON) and `uninstall`, without interaction;
- `files/`: what goes onto the device.

A new version = replace the files, bump `version` and update the pins with
`python -m app.cli sso-plugin-pins --write` (without `--write` it only checks; the test
`test_plugin_json_pins_every_file` fails as long as a pin is wrong). Every device with an older
version is then *outdated*.

If someone else rolls out the plugin (like ClusterForge for Home Assistant), `plugin.json`
with `"deploy": "extern"`, a `deploy_note`, optionally `"domain_only": true`, the `redirect_path`
(for *Found in Authentik*) and a `web_check` that `check_web` knows is enough. No installer, no
files: Vault-X registers, shows the Authentik settings and checks. **The Vault-X repository is public:** never tokens, passwords, client
secrets or internal addresses in a plugin (the test `test_bundle_has_no_private_details` guards
this).

## Vault-X or ClusterForge as the deployer

Vault-X is the register and rolls out itself over SSH: that way it works standalone, also without ClusterForge,
and the password stays with you. ClusterForge rolls out Vault-X itself; if ClusterForge later also
wants to place SSO plugins, it can use the same folder from the Vault-X repository with the same
`vaultx-install.sh`.

## Home Assistant (rollout via ClusterForge)

The `sso_login` integration puts a *Sign in with Authentik* button on the Home Assistant login page
(OIDC, authorization code with client secret). ClusterForge places it in `/config/custom_components/sso_login`
and syncs `/config` to the nodes of the cluster; that is why this plugin has no bundle and no SSH
in Vault-X (`"deploy": "extern"` in `plugin.json`). Vault-X:

- keeps track of the version (register) and shows what must be in Authentik: provider *Confidential*,
  grant type *authorization_code* (explicitly on), subject mode *Based on the User's hashed ID*,
  redirect URI **strict** `https://<domain>/auth/sso_login/callback`, application with slug
  `home-assistant` and a binding on the group `homeassistant-admins`. You only enter the client secret in
  Home Assistant, never in Vault-X;
- refuses an IP address as web interface: the button only works through the domain;
- checks (the *Check* button and daily), without SSH and without a password:
  - **local login**: `GET /auth/providers` must show the `homeassistant` provider. The local
    HA login always keeps working (HA app, API tokens, safety net when Authentik is down);
  - **integration loaded**: `OPTIONS /auth/sso_login/callback`. If the route exists, Home
    Assistant answers with 403 or 405; without the integration with 404. This way the integration's code does not run and
    the check never counts as a failed login (Home Assistant's `ip_ban`);
- reports a problem through ntfy (*SSO plugin not working: …*, then *Resolved*) and on the dashboard.

Registering: Home Assistant shows up under **Found in Authentik** as soon as Authentik knows the redirect URI;
*Register* fills in the form. Or *Add device* > plugin *Home Assistant…*: name,
web interface (`https://<domain>`), slug and group (default `home-assistant` and
`homeassistant-admins`) and, for information, the mapping `authentik-user=HA-user`. On the
SSO migration page, OIDC through this integration is the target method for Home Assistant (forward auth
would block the HA app).

## Already installed? Found in Authentik

If a plugin is already on a device (installed by hand), Vault-X recognises that by the
redirect URI in Authentik (e.g. `https://firewall2.example/authentik-sso/callback.php`). Under
**Found in Authentik** you click *Register*: the form is filled in and "The plugin is already on
this device" is ticked. Vault-X then installs nothing, immediately checks the login page and the button
(without SSH) and sets the version to *unknown*; a rollout from Vault-X sets the real version.
