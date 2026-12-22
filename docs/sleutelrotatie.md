# Replacing the key of your vault (key rotation)

Plugin `sleutelrotatie` (on by default). Everything in your vault is encrypted with one *user key*.
If you think it leaked (a device that was in the wrong hands while the vault was open, a stolen
export, a compromised server), a new master password is not enough: that only wraps the same key
again. A key rotation creates a **new user key** and encrypts everything again, like *Also rotate
my account's encryption key* in Bitwarden.

## In the web vault

*My vault > Apps, devices and security > Change master password*: enter your current master
password and tick **Also replace the encryption key of my vault**. A new master password is
allowed but not required: leave the new fields empty to keep your current one. You see per kind
how much has been encrypted again; keep the tab open until *Key of your vault replaced* appears.
Below it is the **Key rotation** card with *Undo* and *Delete backup now*.

- If it is not possible, the reason is shown under the checkbox (see *How it works*, step 1).
- Values that could not be decrypted before the rotation stay as they were; the result says how
  many and of which kind.
- If an item still uses a very old encryption format (type 0 or 1, without strong integrity
  check), the rotation stops without changing anything: open and save that item in a Bitwarden app
  first.
- Emergency access for someone whose key changed in the meantime (a new vault) does not get the
  new key: confirm that person again under *Emergency access*.
- If the connection dropped right when replacing, the web vault checks whether it succeeded
  anyway; only if it did not, it cancels the staging.

## What gets replaced

Everything encrypted with your user key, in one go:

- your items, with their versions (item history), the keys and names of their attachments, and
  items in the trash or archive;
- folders, Sends (the key of every Send; the link you shared keeps working);
- emergency access: every trusted person gets the new key, encrypted for their public key;
- notes, with their versions and attachments;
- the Configs vault, with versions;
- the browser profile of Vault-X Invuller (bookmarks, settings);
- the private key of your key pair.

The **key pair stays**: your fingerprint phrase does not change, and shared vaults (the
organization key is encrypted with your public key) keep working. The content of item attachments
does not change either: each has its own key, only that key is encrypted again.

Vault-X never sees a key in the process: your browser decrypts and encrypts everything, the server
only replaces blobs.

## What you notice

- All devices are signed out, as after a new master password: the Bitwarden apps, Vault-X Invuller,
  Vault-X Sync in Obsidian and other tabs with the web vault. Sign in again there.
- *Unlock with Authentik* in the Invuller is revoked; turn it on again afterwards.
- Open *Log in with device* requests are refused.
- A *Notes* or *Configs vault* tab that was still open with the previous key can no longer save:
  it gets the message that the key was replaced. Lock and unlock there again. That way nothing is
  ever added with the old key.
- **Vault-X Invuller** (0.9.4) signs out by itself and says why on the sign-in screen; sign in
  again. Older versions show an error until you sign out and in again.
- **Vault-X Sync** in Obsidian reports "you are signed out"; unlock again. Every note then has a
  new revision with the same content: from 0.2.3 the plugin rewrites nothing for that and makes no
  conflict copies (older versions rewrite everything once).
- **Sync with HomeCloud-X**: the next snapshot (or right away with *Send to HomeCloud-X now*) has the new key.
  Older snapshots at HomeCloud-X stay readable with your previous master password; delete them there if
  your old key leaked.

## Backup and undo

The old state is kept for **7 days**, encrypted with the old key. As long as nothing changed since
(no item, note, config, ... changed, and no new master password), you can **undo** the rotation:
everything comes back as before, **including your previous master password**, and all devices are
signed out again.

Rotating because you think your old key leaked? **Then delete the backup right away**: whoever has
the old key can read that backup as long as it exists. A next rotation also deletes the backup of
the previous one. After 7 days Vault-X cleans it up by itself (checked every hour).

## How it works

1. **Start** with your master password. A rotation that was still running is dropped. If it is not
   possible (e.g. an attachment in the old format without its own key, or the newer v2 keys of a
   Bitwarden app), Vault-X says why.
2. Per kind, your browser fetches the rows, decrypts them with the old key, encrypts them with a
   new one, **verifies** that the new version gives the same result, and stages them. With every
   row it sends the version it read (revision or revision date).
3. **Replace**, again with your master password: in one transaction, under the lock of your vault.
   If something is missing, or something changed in the meantime (another device saved a note),
   nothing changes and your browser only stages that again. Whatever was deleted in the meantime
   is simply dropped.

Staging may take at most 2 hours. If you cancel or close the tab, Vault-X cleans up what was staged.

## Storage

During staging and as long as the backup exists, everything the user key encrypts is in the
database **twice** (new and old), including the content of note attachments. With many or large
note attachments the database (and the nightly `pg_dump`) therefore grows temporarily; delete the
backup when you are sure.

## API

For the web vault; with the web interface session (cookie and CSRF header), everything per user.

| Method and path | What |
|---|---|
| `GET /api/v1/me/vault/key-rotation` | State: `key_generation`, the running rotation, the last one (with `backup_until`), and why it is not possible (`blockers`) |
| `POST /api/v1/me/vault/key-rotation` | Start: `{"master_password_hash"}`; returns the id and the number of rows per kind |
| `GET .../key-rotation/{id}/rows?kind=...&after=...` | Rows still to be staged (500 per page, `next` for the next one) |
| `PUT /api/v1/me/notes/key-rotation/{id}/rows` | Stage: `{"kind", "rows": [{"id", "stamp", "values"}]}` |
| `PUT /api/v1/me/notes/key-rotation/{id}/files/{file_id}` | Stage a note attachment (the EncArrayBuffer, name in `X-VaultX-File-Name`) |
| `POST .../key-rotation/{id}/commit` | Replace: like *Change master password*, plus `private_key`; 409 `key_rotation_incomplete` with `pending` per kind |
| `POST .../key-rotation/{id}/undo` | Undo with the backup: `{"master_password_hash"}` |
| `DELETE .../key-rotation/{id}` | Cancel staging, or delete the backup right away |

Kinds (`kind`): `cipher`, `cipher_version`, `attachment`, `folder`, `send`, `emergency`, `note`,
`note_version`, `note_file`, `config`, `config_version`, `profile`.

Staging lives under `/api/v1/me/notes/` because nginx allows larger requests there (30 MB in
`deploy/debian/nginx-vaultx.conf`, for note attachments); the rest of the API keeps 1 MB. The web
interface sends the header `X-VaultX-Key-Generation` with every change (the generation that
`POST /api/v1/me/vault/unlock` returned); for notes and configs the answer is 409 `key_rotated`
when it no longer matches the vault. It fetches note attachments with `?g=<generation>` added: the
browser stores an attachment under its id, and a rotation changes the content under that id.

Audit: `vault.key_rotation.start`, `.commit` (counts per kind, signed-out devices), `.undo`,
`.cancel`, `.backup_delete`.
