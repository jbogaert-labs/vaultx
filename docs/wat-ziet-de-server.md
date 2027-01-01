# What does the server see?

Vault-X stores three kinds of data:

1. **End-to-end encrypted**: only your browser or app can read it, with your master password. The
   server stores encrypted text and cannot look into it or search it.
2. **Encrypted with the server's key** (`VAULTX_SECRET_KEY`): secrets Vault-X itself
   needs, such as the Authentik token. Vault-X opens them when it uses them.
3. **Plainly readable**: what Vault-X itself must show, search or check, such as Links and the
   audit log.

Below that, per part: what falls into which kind, what ends up in ntfy notifications, logs and backups
and what other services get to see from Vault-X. What happens when someone takes over the server
is in [runbook-server-overgenomen.md](runbook-server-overgenomen.md#what-still-protects-you).

## In short

| Part | How it is stored | What Vault-X does see |
|-----------|-------------|---------------------|
| Vault: items, folders, attachments, versions (Bitwarden apps, web vault, Invuller) | end-to-end | item type, folder, favourite, trash, archive, dates, attachment size and the shape of an item ([more](#the-vault)) |
| SSH vault | end-to-end (they are vault items) | as the vault |
| Shared vaults | end-to-end, with the organisation's key | the organisation's name, who is a member, who sees which collection and which item is in which collection |
| Sends | end-to-end; the key is only in the `#` part of the link | type, size, dates, how often opened, whether it has a password |
| Emergency access | your user key, encrypted with the trusted person's public key | who trusts whom, the waiting time, requests |
| Notes (also Kanban, Excalidraw, attachments and versions) | end-to-end: title, folder, text, pinned, file names | count, size, dates |
| **Published notes** (plugin `notities-publiceren`, off by default) | **readable**: the page your browser made of it | title and text of that page, how often opened |
| Configs vault | end-to-end: path, language and content together | count, size, dates |
| App secrets (plugin `app-geheimen`, off by default) | end-to-end: name and value of every secret; the key is in the token of the machine | names of apps, environments and machines, count, size, dates, which machine read which secret (by id) when and from which IP address |
| Vault-X profile (Invuller bookmarks and settings) | end-to-end | which part, when, which device |
| Unlock with Authentik (Invuller) | your user key, encrypted with a key that only lives in the extension | which device |
| **Links**: links, collections, tags, readable copies, highlights, feeds, broken links | **readable** | everything: that way Vault-X can search and check them |
| **Audit log** | **readable** | who, what, when, with IP address and browser |
| Accounts, teams, apps, NPM, Authentik, SSO | readable | everything except the secrets below |
| Integration secrets, second step, NPM password | encrypted with `VAULTX_SECRET_KEY` | Vault-X opens them itself when it needs them |

## End-to-end encrypted

Your browser or app encrypts everything with your **user key**, and that user key is itself encrypted with a
key from your master password. The master password never reaches the server: it gets a derived
hash and hashes that once more (PBKDF2-SHA256, 600,000 iterations, own salt). Encryption uses
EncString type 2 (AES-256-CBC with HMAC-SHA256), like Bitwarden. That is why the web vault, *Notes*
and the *Configs vault* search in your browser: the server cannot.

### The vault

Readable for Vault-X:

- per item the type (login, note, card, identity, SSH key), the folder (only the id: the name is
  encrypted), favourite, trash, archive and when it was created and changed. Vault-X
  needs those to synchronise;
- the **shape** of an item as the Bitwarden apps send it: how many addresses, fields and old
  passwords there are, how an address is matched, whether it contains a TOTP key or passkey, whether
  the master password is asked again, and a few dates (such as when the password
  changed). Never a value: with Bitwarden itself it is just the same;
- the size of an attachment (name and content are encrypted);
- in the version history (50 per item) the same encrypted data, plus who replaced the item.

What your browser or the Invuller deliberately tells Vault-X, always with only the **id** of an item:

- that the password has leaked (plugin *Password health*: no password, hash or count);
- the expiry date (plugin *Expiry overview*);
- on which host the Invuller filled it in, and whether the login failed afterwards (kept for 30 days).
  Since Invuller 0.9.22 you can turn that off per browser (*Settings > Insights*: Vault-X then
  deletes what that browser reported) and delete all of it with *Clear insights* on *My vault*;
- on *SSO management*: which item the Invuller uses for an app.

So Vault-X can link an item id to a site, but not to a name, username or
password. Also readable: your **equivalent domains** (plugin *domeinen*, as with Bitwarden) and the
domains for which the apps request an **icon** (`/icons/<domain>/icon.png`, see
[Other services](#what-other-services-see)).

### Shared vaults, Sends and emergency access

- **Shared vaults**: the organisation's key is encrypted per member with their public
  key; collection names are encrypted too. Readable: the organisation's name, the members
  and teams, who sees which collection and which item is in which collection. When confirming a
  member your browser encrypts for a public key from the server: compare the
  [fingerprint phrase](bitwarden.md#shared-vaults-organisations-and-collections).
- **Sends**: name, note, text, file name and file are encrypted. The key is only
  in the `#` part of the link, and a browser never sends that to a server (not to NPM either).
  Of a password Vault-X only stores an HMAC of the proof the app derives from it. Readable:
  type, size, expiry and deletion date, how often opened (and the maximum), whether it is one-time or
  disabled and whether your e-mail address is hidden. Vault-X deletes the content of a one-time Send
  as soon as it has been opened.
- **Emergency access**: your user key, encrypted with the trusted person's public key.
  Vault-X only releases that blob after the waiting time or your approval, and cannot open it itself.

### Notes, Configs vault and the rest

- **Notes**: per note one EncString with title, folder, text and pinned; attachments with an
  encrypted name; versions encrypted the same way. Kanban boards and Excalidraw drawings are regular
  notes (or attachments). Vault-X Sync for Obsidian encrypts the same way. Readable:
  revision, dates and size, and for 90 days the id and time of a permanently deleted
  note (so Vault-X Sync removes it on your other devices too).
  A note you publish (plugin `notities-publiceren`, off by default) is also on the server as a
  readable page: title, text and images as your browser prepared them, without
  attachments, secrets, properties or links to other notes. Of the link Vault-X only stores a
  hash. See [notes.md](notes.md#publishing).
- **Configs vault**: path, language and content together in one EncString, with the file's id in it (so the
  server cannot swap two files unnoticed). Paths never appear in the address bar. See
  [configs-kluis.md](configs-kluis.md#what-the-server-sees).
- **App secrets**: the name and the value of a secret are encrypted in your browser with a key per
  environment, and per machine with a key that is only in the token of that machine. Vault-X stores
  of a token only the hash of a login key derived from it, so it cannot open what it hands out.
  Readable: the names of apps, environments and machines, the expiry date and allowed networks of a
  token, and the list of reads. See [app-geheimen.md](app-geheimen.md#threat-model).
- **Vault-X profile**: one encrypted blob per part (bookmarks, settings), with the name
  of the device that wrote it.
- **Unlock with Authentik** (Invuller): the user key, encrypted with a random key that
  only lives in the extension. Without that key the row in the database is worthless.
- **Unlock with a passkey** (plugin `kluis-passkey`, off by default): the user key, encrypted with
  a key only the passkey can make (PRF). Vault-X never sees that key, not even when
  unlocking. See [bitwarden.md](bitwarden.md#unlocking-with-a-passkey-plugin-kluis-passkey).
- **Key rotation**: for 7 days the old encrypted values, to undo
  ([sleutelrotatie.md](sleutelrotatie.md)). Those are end-to-end encrypted too.

## What Vault-X simply reads

### Links

Links is a bookmark manager like Linkwarden, **not** end-to-end encrypted: address, title,
description, tags, collections, the readable copy of a page, your highlights in it (with their
notes), feeds and the outcome of the broken link check are readable in the database. That way Vault-X searches the text of thousands of
pages and fetches pages and feeds itself. *Save in Links* in the Invuller sends the address,
the title and the selected text. So an address with a token or password in it belongs in the vault,
not in Links. A collection you share (plugin `links-delen`, off by default) can also be read by the people
with the link: titles, addresses, descriptions and tags. Of that link Vault-X only stores a hash. See
[links.md](links.md#sharing-a-collection-plugin-links-delen).

### Audit log

Per row: time, who (e-mail address or username, or *system*), action, outcome, target (usually an
id), IP address, browser (user agent), request ID and details. Details are ids, counts and hosts:
never content, titles, paths or passwords. Exports and imports are listed with counts only.
By default Vault-X keeps everything; with `VAULTX_AUDIT_RETENTION_DAYS` (at least 90) it cleans up older rows
([audit.md](audit.md#retention)).

### Accounts, sessions and devices

- **Users**: name, e-mail address, username and groups from Authentik.
- **Vault-X password** (signing in without Authentik): it passes through Vault-X when signing in and is
  only stored as an Argon2id hash. With an LDAP login Vault-X passes the password on to LDAP (a
  bind) and does not store it.
- **Sessions** of the web interface: a hash of the token, the IP address, the browser and whether Authentik
  saw a second step.
- **Bitwarden apps and the Invuller**: device name, type, version and last seen; refresh
  tokens only as SHA-256.
- **Log in with device** (plugin): the IP address of the request, to show it to the device
  that approves. The user key goes encrypted for the new device.
- **Security keys and passkeys**: the public key, the name and when they were last used
  (for a passkey to unlock also the wrapped user key above). **API keys**:
  only a hash, with the IP address of the last use.

### Clean-up

**An update never removes anything by itself.** The hourly clean-up is off until an administrator sets a
period in the env file, on a new installation too, because an old backup may be restored there. What is
removed is gone for good; a backup still holds what was there when it was made. Two settings, each `0`
(off) by default and independent of the other:

| Setting | Removes |
|---|---|
| `VAULTX_CLEANUP_DAYS=365` (at least 30) | sessions that ended, signed-out devices, closed notification states, decided access requests and old NPM changes older than this many days (protecting and publishing a host stay in the journal). Also Sends past their deletion date, the filling history after 30 days, old *log in with device* requests and unfinished uploads |
| `VAULTX_VAULT_DELETED_VERSIONS_DAYS=180` | the versions of vault items that were permanently deleted this many days ago ([bitwarden.md](bitwarden.md#previous-versions-of-items-nothing-is-silently-lost)) |

Restart Vault-X after a change, and set the same values on every node. The first round starts five minutes
later. With the clean-up off, a user's own expired Sends and unfinished uploads are still removed when that
user uses them, as before.

### Homelab

Catalogue, NPM connections and hosts (with their Advanced config), the journal of changes in NPM,
the nightly config export of NPM and Authentik, SSO migration, SSO management, teams and
access requests are readable in the database, always **without** passwords, client secrets or
tokens. Of an SSO plugin Vault-X stores the address, the SSH user and the confirmed host key;
never the SSH password or private key of a rollout ([sso-plugins.md](sso-plugins.md#the-ssh-password-or-private-key)).

## Encrypted with the server's key

What Vault-X must use itself, it can also read. It encrypts this data with AES-256-GCM,
with a key from `VAULTX_SECRET_KEY` and a separate context per value:

- all settings under *Integrations*: Authentik API, ntfy, HIBP, Sync with HomeCloud-X (including the token and
  the passphrase), push relay, ...;
- the NPM account's password, the client secrets of automatic login and the bind password
  for LDAP;
- the secrets of your authenticator app (the second step of the vault and of the Vault-X login) and the
  Bitwarden CLI's API key.

Without `VAULTX_SECRET_KEY` a dump of this data is worthless; with the key it is readable.
What ClusterForge puts in the environment (`/etc/vaultx/vaultx.env`, such as `NTFY_TOKEN`) is
readable there for root and the service. With a different key exactly this data (and the passwords
of Sends) no longer opens; the rest just works: see
[backup.md](backup.md#a-different-vaultx_secret_key) and the `geheime-sleutel` check of `doctor`.

Never readable, only as a hash: the Vault-X password, the hash of your master password, tokens of
sessions and apps, API keys, recovery codes and the password of a Send. **Never stored**: your
master password, the key of a Send and the SSH password of a rollout.

## ntfy notifications

A notification says **what** happened, with counts, a problem ID and a link to the right page
in Vault-X. Never who, from which IP address or with which browser (that is in the audit log behind the
link), and no names of items or notes. Vault-X strips e-mail addresses and tokens once more to be
sure. Notifications stay in ntfy's cache for 72 hours. See
[ntfy.md](ntfy.md#rules).

## Logs

- Vault-X writes to the node's journal (`journalctl -u cf-vaultx`, on a Debian container
  `-u vaultx`). Per request a line with IP address, method, path with query and status. The content of
  a request is not in it: no passwords, vault content or e-mail address when signing in. It does contain
  ids (of items, links, notes) and which pages and features you use. Codes and tokens in an
  address become `***` (`access_token`, `code`, `token`, `state` and `ssoToken`, as with log in with
  device or coming back from Authentik; since #349), as does what you search for (`q`, `tag` and `search`: Links,
  users, catalogue, recovery link) and the domain in `/icons/<domain>/icon.png` (since backlog 231).
- Errors and warnings are included with the request ID (`X-Request-ID`). Vault-X logs ids,
  counts and hosts in them, no e-mail addresses, passwords or tokens. On a database error it leaves out the
  query values (since #348), and also the value PostgreSQL itself puts in its message: on
  a conflict (`Key (email)=(***) already exists`), a reference that does not exist, a row that breaks a
  rule or input of the wrong type (since backlog 232). Table, column and rule stay.
- The nginx on the nodes and NPM also log every request (IP address, path with query, browser), without masking
  anything. Those codes are one-time and short-lived, but how long such a log is kept is something you
  set there.

## Backups

- **The nightly `pg_dump`** contains the whole database. What is end-to-end encrypted stays
  that way (`verify-backup` checks it); Links, the audit log (with IP addresses), accounts and the
  homelab config are readable in it; the secrets from above only with `VAULTX_SECRET_KEY`.
  `deploy/debian/backup.sh` puts the env file in the same folder as the dump: whoever has that folder also
  has the NPM password, the tokens and the second-step secrets, although your vault stays closed.
  Set `VAULTX_BACKUP_AGE_RECIPIENTS` to encrypt both with a key that is not on the server
  ([backup.md](backup.md#encrypting-the-backups)).
- **The config export** of NPM and Authentik (every night, in the database) leaves out every field with a secret
  ([config-export.md](config-export.md)).
- **Sync with HomeCloud-X**: vaults, notes and the Configs vault (end-to-end encrypted), together with what
  is readable on the server about users, organisations and teams (names, e-mail addresses,
  KDF settings), all of it encrypted once more with AES-256-GCM and the passphrase. HomeCloud-X only sees the header: time, instance, version,
  schema and counts. Links, Sends, sessions, devices and the audit log are not included. The passphrase
  is stored encrypted in Vault-X (needed to send): whoever has the server opens the outer layer, not
  your vault ([media-sync.md](media-sync.md#what-is-in-it-and-what-is-not)).
- **What you export yourself** (vault, notes, Configs vault, emergency kit) is made by your browser. Vault-X only gets
  the counts, for the audit log and an ntfy notification. An export without a password is stored
  unencrypted on your device.

## What other services see

| Service | What they see | When |
|--------|-------------|---------|
| Websites in your vault | the IP address of Vault-X fetching their icon, not your browser | when an app or the web vault shows an icon; `VAULTX_VAULT_ICONS=false` turns fetching off (the apps then still ask Vault-X for the icon; turn it off in the app too) |
| Websites in Links | the IP address of Vault-X, without cookies | plugins `links-archief`, `links-controle` and `links-rss` (off by default) |
| Have I Been Pwned | the first 5 characters of the SHA-1 of a password, from the IP address of Vault-X | plugin `wachtwoordgezondheid`; off with *Integrations* > HIBP or `VAULTX_HIBP_ENABLED=false` |
| Whoever opens a shared collection | the titles, addresses, descriptions, tags and dates of the links in that collection, not who shared | plugin `links-delen` (off by default), only with a secret link you made yourself |
| 2FA Directory | only the IP address of Vault-X fetching the list of sites at most once a week; not which sites are in your vault (your browser compares) | plugin `tweestap-mogelijk` (off by default) |
| Bitwarden push relay | random ids, the app's push token, the kind of change and the id of the item | plugin `push` (off by default), [bitwarden-gsm.md](bitwarden-gsm.md) |
| HomeCloud-X | the encrypted snapshot and the header | plugin `media-sync` |
| ntfy | the text of the notifications | plugin `ntfy` |
| GitHub | that Vault-X asks for a newer version (of Vault-X, and the latest release of Authentik and NPM) | plugin `updates` (off by default), only when an administrator looks |
| Authentik | every sign-in through Authentik, and what Vault-X requests or changes with its token | with the Authentik connection |
| NPM | what Vault-X requests or changes with the service account | with an NPM connection |

## What you can do yourself

- A **long, unique master password**: whoever has the server must guess it to read anything.
- No secrets in **Links** (address, title or description): those belong in the vault.
- A **retention period** for the audit log if you do not want to keep years of IP addresses.
- **Turn off plugins** you do not use (*Settings > Plugins*): what is off contacts nobody.
- Do not keep **backups and the env file** together in a place others can read.
- Do not unlock anything in the browser if you suspect the server has been taken over: the web vault's code
  comes from the server ([runbook-server-overgenomen.md](runbook-server-overgenomen.md)).
