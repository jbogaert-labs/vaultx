# Runbook: has the server been compromised?

For when you suspect someone else had control of a Vault-X node, the database or the Vault-X host in
NPM: an unknown sign-in, a node running a different commit than you rolled out, a change nobody
made. Work through the steps in order and note the time each time.

Not for a lost phone or laptop (*My vault* > *Apps, devices and security* > **Sign out everywhere**
is enough there) and not for one leaked password of a site.

## How you notice

| Where | What |
|---|---|
| ntfy (channel `vaultx`) | *Sign-in without Authentik from outside* or *New device on a vault* that you did not do, an export or emergency kit you did not make, *Emergency access requested* by someone unexpected, or *Audit log: chain broken*. These notifications live outside Vault-X: whoever has the server can no longer take them back. |
| *My vault* > *Apps, devices and security* | A device you do not know, or a device that signed in **via another device** or **via Authentik** while you did not. |
| *Audit* | `user.admin_changed`, `user.created`, `user.identity_linked`, `integration.updated`, `plugin.updated`, `api_key.create`, `browser_extension.upload`, `vault.export`, `vault.auth_request.approve`, changes to NPM hosts (`npm_host.*`) or an SSO plugin rollout (`sso_plugin.*`) that nobody did. **Verify chain** (or the daily `audit` check in *System status*) reports a row that does not match. |
| *System status* (or `python -m app.cli doctor` per node) | **nodes**: a node with a *different commit* than the merge commit you set in ClusterForge; **migrations**: the database is newer than the code. |
| The Bitwarden apps | They sign you out unexpectedly, or ask for your second step again while you changed nothing. |
| The web vault | A prompt for your master password at an odd moment, or a `security.csp_violation` entry in the audit log (the browser blocked a script). |
| Authentik, NPM, ClusterForge | An admin, token, flow or redirect URI you do not know (Authentik: *Events*); a proxy host whose upstream, certificate or forward auth changed (NPM: *Audit Log*); a different version or env value on the cluster (ClusterForge). |

## What still protects you

Your vault, notes and the Configs and SSH vault are **end-to-end encrypted**. Whoever has the server
only has encrypted data, your encrypted user key and a hash of your master password (the server
hashes what the app sends once more with PBKDF2, 600,000 iterations). To read anything they must
guess your master password, going through your KDF (PBKDF2 or Argon2id) for every attempt. A long,
unique master password is the real protection here.

On top of that, for Vault-X's own clients (web vault and Invuller), see also
[bitwarden-meldingen-2026.md](bitwarden-meldingen-2026.md#a-malicious-server-eth-zürich-february-2026):

- **KDF minimum**: they refuse PBKDF2 below 600,000 iterations and a too weak Argon2id. A server can
  therefore not make them sign in with a derivation that is cheap to crack. The Bitwarden apps
  accept PBKDF2 from 5,000 iterations: there the strength of your master password counts even more.
- **MAC**: they only accept encryption with a MAC (EncString type 2) and verify it before
  decrypting. A server cannot change encrypted text unnoticed.
- **Fingerprint phrase**: when confirming a member of a shared vault, for emergency access and for
  log in with device, your browser encrypts for a public key the server gives. Always compare the
  five words via another channel (phone, side by side): a key of the server itself gives other
  words.
- **Notes**: a server that swaps the content of two notes is noticed (the browser reports it).
  Swapping fields of vault items is possible, as with Bitwarden itself.

What does **not** protect:

- **The code of the web vault.** It comes from the server. Whoever has the server can serve a web
  vault that reads your master password as soon as you unlock (also in *Notes*, the *Configs vault*
  and the *SSH vault*). The same goes for what you download from the server: the Invuller (the
  Chromium zip) and the Obsidian plugin Vault-X Sync. The Bitwarden apps from the stores do not have
  that problem.
- **What Vault-X encrypts with `VAULTX_SECRET_KEY`**: the integration secrets, the password of the
  NPM account, client secrets of automatic sign-in, the LDAP bind password and the secrets of your
  authenticator app (second step). Whoever had the server knew those.

## What you do

### 1. Shut it off

1. Disable Vault-X's proxy host in NPM (*Disable*), so nobody can reach it from outside.
2. If a node itself looks compromised, stop Vault-X on every node: `systemctl stop cf-vaultx`.
3. **Unlock nothing in the browser** (web vault, Notes, Configs vault, SSH vault) and install or
   update nothing from the server until step 4 is done. The Bitwarden apps keep an offline copy of
   your vault: you can carry on with that (read-only).
4. Do not roll out an SSO plugin via SSH: a compromised server can read the password you type there.

### 2. Keep evidence

Before you restore or wipe anything, on a machine other than the nodes:

- a dump of the current database (`pg_dump -Fc`, as in [backup.md](backup.md)), separate from your
  regular backups;
- `journalctl -u cf-vaultx` of every node and the nginx logs on the nodes;
- an export of the audit log (*Audit* > **Export (CSV)**, or from the dump), Authentik's *Events*,
  NPM's *Audit Log* and the notifications in ntfy (72 hours in the cache).

### 3. Since when?

Find the first odd moment: the oldest odd row in the audit log, ntfy, Authentik or NPM, or the first
node with a different commit. Everything that changed in Vault-X after that is suspect. Every backup
from before that moment is a candidate for step 5.

### 4. A clean Vault-X

1. Rebuild the nodes in ClusterForge, with a merge commit you know as *Version of Vault-X* (never
   `main`). Do not trust the existing nodes anymore.
2. New **`VAULTX_SECRET_KEY`** (64 random characters) and a new password for the database user. With
   a new key every secret from the list above is unreadable: that is intended, you fill them in again
   in step 6. Signed-in browsers and Bitwarden apps do stay signed in (their sessions do not depend on
   that key): you sign them out in step 7.
3. Check per node: `python -m app.cli doctor` gives **nodes OK** (the same commit everywhere).

### 5. Restoring from a dump

If anything in your data changed since the first odd moment (items, notes, users, organizations),
restore a dump from **before** that moment:

1. First export your vault in a Bitwarden app with a recent copy (*Export*, JSON with a password),
   so you see what was added since. Treat that export as suspect and keep it no longer than needed.
2. Verify the dump: `python -m app.cli verify-backup --into vaultx_verify --upgrade <dump>` (see
   [backup.md](backup.md#checking-whether-a-backup-can-be-restored)). With the new
   `VAULTX_SECRET_KEY` the *secret key* check fails (the old NPM passwords do not open); that is
   correct.
3. Restore it as in [backup.md](backup.md#restoring) and then put back by hand what was really yours
   since.

### 6. Renewing secrets outside Vault-X

Renew what Vault-X knew and fill in the new secret on *Integrations* (or in ClusterForge for the env
values):

| What | Where you renew it |
|---|---|
| Vault-X's API token in Authentik | Authentik: delete the old token, create a new one with the same permissions ([authentik.md](authentik.md)). Also check what that token did: admins, tokens, flows, providers and outposts. |
| Client secret of Vault-X's OIDC provider | Authentik: Vault-X's provider > new client secret; in ClusterForge `VAULTX_OIDC_CLIENT_SECRET`. Check the redirect URIs. |
| Password of Vault-X's NPM account | NPM: new password; in Vault-X fill in the NPM connection again. Check every proxy host (upstream, certificate, Advanced, forward auth). |
| Bind account of the LDAP outpost | Authentik: new password; in Vault-X fill in *LDAP outpost* again and **Test bind**. |
| Client secrets of automatic sign-in | Fill in again per app ([autologin.md](autologin.md)). |
| ntfy token | ntfy: new token for the app account; in ClusterForge `NTFY_TOKEN` or on *Integrations*. |
| Push notification installation | New installation id and key at bitwarden.com/host ([bitwarden-gsm.md](bitwarden-gsm.md)). |
| Token and passphrase of sync with HomeCloud-X | Renew together with HomeCloud-X ([media-sync.md](media-sync.md)). |
| Dashboard API keys (`vxk_…`) | Revoke all keys on your user page and create new ones. |
| API key for the Bitwarden CLI | *My vault* > *API key for the Bitwarden CLI* > **New key**. |

The targets of your SSO plugins: check in *SSO* > *SSO plugins* whether **Check on the device**
shows changes, and only roll out again on the clean Vault-X.

### 7. Your account and your vault

On the clean Vault-X, via the LAN address (the proxy host in NPM is still off), for every user (other
users do steps 2 to 5 themselves):

1. **Set up the second step again.** The secrets of your authenticator app were known and do not
   work with the new key anymore. Reset them on a node first:
   `python -m app.cli reset-vault-2fa <e-mail>` and `python -m app.cli reset-login-2fa <login>`.
2. **Sign out everywhere** (*My vault* > *Apps, devices and security*). Sessions and devices from the
   dump are still valid, also with a new `VAULTX_SECRET_KEY`. This signs out every browser, every
   Bitwarden app and every device that unlocks with Authentik, and "remember 2FA" expires. Then sign
   in again and check the device list: it must be empty (signed-out devices are listed separately).
3. Set up your second step again, with a new QR code and new recovery codes. Also check the list of
   security keys and remove one you do not know.
4. **Change master password** (*My vault* > **Change master password**, with Argon2id).
5. **Who has access**: emergency access (who, which kind, waiting time), members of shared vaults
   and who is waiting for confirmation, teams and admins on *Users*. Delete all Sends.
6. Turn the proxy host in NPM back on. Sign in to the Bitwarden apps again, reinstall the Invuller
   and Vault-X Sync from the clean Vault-X (*Browser extensions*), and check that the fingerprint
   phrase in your apps is the same as in the web vault.

### 8. Was your master password at risk?

If you unlocked anything in the browser while the server could not be trusted, or typed your master
password into something that came from the server, assume that **your master password and your user
key are known**. A new master password alone does not help then: it only wraps the same user key
again, and whoever has that key and an old copy of the database reads everything. Then:

1. Change the **passwords in your vault itself**, starting with what opens the most: Authentik,
   Proxmox, OPNsense, NPM, your e-mail, the bank. For NPM, Proxmox and OPNsense Vault-X can do that
   itself ([rotating passwords](bitwarden.md#rotating-passwords-npm-proxmox-opnsense)). Also create
   new SSH keys and remove the old ones from `authorized_keys`, and replace the secrets in your
   Configs vault.
2. **Replace the key of your vault**, only once the server is clean again (step 7): *My vault* >
   **Change master password**, tick **Also replace the encryption key of my vault** and choose a new
   master password at the same time. Then click **Delete backup now**: that backup is encrypted with
   the old key. Items, folders, Sends, notes, the Configs vault and emergency access thus get a new
   key, without export and import. See [sleutelrotatie.md](sleutelrotatie.md).
3. The **key pair** stays the same in the process (and so does your fingerprint phrase), and whoever
   had your old user key could also read your private key. Recreate shared vaults therefore (their
   key is encrypted with your public key): new shared vault, move the items, delete the old one. If
   you also want a new key pair, that is only possible with a new vault: export in a Bitwarden app
   (JSON with a password), empty the vault (*My vault* > *Apps, devices and security* > **Empty
   vault**), activate it again with a new master password and import in the extension or the desktop
   app (*Import*, see [bitwarden.md](bitwarden.md#importing)). Export notes and the Configs vault
   separately beforehand (emptying the vault wipes them), and set up emergency access again.

If you only used the Bitwarden apps from the stores during that period, steps 6 and 7 are enough.

### 9. Afterwards

- Turn on ntfy if it was not yet, with the notifications from *How you notice* above.
- Have `verify-backup` run every night and keep backups and audit log exports on another machine.
- Write down what happened and since when, for next time.

## What you never do

- "Quickly clean up" a suspect node and keep it running: rebuild from a known commit.
- Type your master password into the web vault of a server you do not trust.
- Reuse the old `VAULTX_SECRET_KEY` or old tokens on the clean Vault-X.
- Wipe evidence before step 2, or restore a dump into the live database without `verify-backup`
  first.
