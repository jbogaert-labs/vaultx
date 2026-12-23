# Runbook: fully restoring Vault-X from HomeCloud-X

For when Vault-X is gone (cluster broken, database lost, nodes rebuilt) and the snapshot on **HomeCloud-X**
is your last copy. Follow the steps in order. Up to and including step 1 you don't need Vault-X.

What you need:

- the **snapshot passphrase** (in your emergency kit or on paper, not only in Vault-X);
- your **master password** (email address + master password open the vault after the restore);
- access to ClusterForge and HomeCloud-X.

Do you have a recent pg_dump of the nodes (`/var/backups/vaultx` on the database node)? That one is
more complete (also Sends, devices, audit, NPM and Authentik settings): see [backup.md](backup.md).
This runbook is for when it is no longer there.

## 1. Read first: the viewer on HomeCloud-X

Open the viewer on HomeCloud-X, load the newest snapshot and unlock with passphrase + master password. So
you have your passwords at once (e.g. Proxmox, ClusterForge, OPNsense) to do the rest. The viewer
works in your browser; Vault-X does not need to run for it. Note from the snapshot header (at the top
of the viewer): **date**, **Vault-X version** and **schema** (e.g. `0045`).

## 2. Setting up an empty Vault-X with the same schema

Restoring only works if the new Vault-X has **the same database schema** as the snapshot.

1. Find the commit of that schema: [CHANGELOG.md](../CHANGELOG.md) shows the schema for every PR with
   a migration (column *Migration*). Take the merge commit of that PR, or a later commit without a new
   migration. With git: `git log --format=%h -1 -- backend/alembic/versions/*_<schema>_*.py` and then
   the merge commit after it on `main`.
2. ClusterForge: create or repair cluster *vaultx* with template *vaultx*, and at **Version of
   Vault-X** that commit (not `main`). See [clusterforge.md](clusterforge.md).
3. The same `VAULTX_PUBLIC_URL` (`https://vaultx.example.com`) and, if you still have it, the same
   `VAULTX_SECRET_KEY` (then the two-step verification of the vaults keeps working, see step 5).
4. On a node: `python -m app.cli doctor` must give `OK database` and `OK migraties`.

## 3. Setting up the administrator and HomeCloud-X

1. Log in as administrator: through Authentik (group `vaultx-admins`) or, if Authentik is down too,
   with `python -m app.cli create-user --username admin --email <email> --admin` followed by
   `python -m app.cli set-password admin` and *Log in without Authentik*. Use the same email address
   as before: restoring reuses that user instead of making a second one.
2. *Integrations* > **Sync with HomeCloud-X**: URL of HomeCloud-X, token, and **the same passphrase** as the
   snapshot. Make a new token for Vault-X in HomeCloud-X if needed.
3. **Don't activate your vault yet** in *My vault*: restoring only works as long as there is no vault
   at all.

## 4. Restoring

*Integrations* > *Snapshots on HomeCloud-X* > **Restore into this Vault-X…**

1. Choose the snapshot. Vault-X shows the header: date, instance, Vault-X version, schema and counts. If
   there is a warning about the schema, go back to step 2.
2. Type `TERUGZETTEN` and click *Restore*. You see how many vaults, items and notes are back.

Without the web interface, on a node: `python -m app.cli media-restore` (newest) or `--id <id>`, or
`--file <snapshot.vxsnap>` if HomeCloud-X itself is gone too but you have the file.

Check: `python -m app.cli media-verify` gives the same counts as live.

## 5. Back in use

- **Web vault**: *My vault* > unlock with your master password.
- **Two-step verification of the vault**: only works with the same `VAULTX_SECRET_KEY`. Otherwise:
  `python -m app.cli reset-vault-2fa <email>` and set it up again. Security keys (WebAuthn) are
  restored too, but only work on `vaultx.example.com`.
- **Bitwarden apps and extension**: signed-in devices are not in the snapshot. Sign out everywhere
  and sign in again (server `https://vaultx.example.com`, email, master password).
- **Vault-X Invuller**: connect again (set up device-bound unlocking again).
- **Obsidian (Vault-X Sync)**: unlock again in the plugin; your notes are already there.
- **Sends**: are not in the snapshot; make them again if you still need them.
- **NPM and Authentik**: their settings are not in the snapshot. Connect NPM again at *Integrations*
  and set the Authentik API token again; the config backup (*Config backup*) helps if you still have
  it.
- **API keys** (dashboard, ClusterForge): create them again on your account page.
- **Sync with HomeCloud-X**: once everything works, *Send to HomeCloud-X now*, and turn `media-verify` (or the
  timer `vaultx-media-verify`) on again.

## 6. What does not come back

Sends, published notes, shared link collections, archived copies of web pages, signed-in devices (also unlocking
with a device) and sessions, the audit, NPM and Authentik connections and API keys.
Everything in the vault and in Notes (with versions and attachments), shared vaults and emergency
access does come back.
