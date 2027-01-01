# App secrets (plugin `app-geheimen`)

Servers, containers and scripts get their passwords and API keys from Vault-X instead of from loose
`.env` files. Off by default: an administrator turns it on under *Settings > Plugins*.

- Secrets per **app** and **environment** (for example `nextcloud` / `production`), separate from
  your personal vault.
- **End-to-end encrypted**: your browser encrypts, the machine decrypts. Vault-X stores encrypted
  text and cannot read a name or a value.
- A **token per machine**: read-only, only the secrets you chose, with an expiry date, optionally
  only from certain IP addresses, and revoked with one click.
- The command **`vaultx-secrets`** fetches the secrets, writes a `.env` (mode `0600`) or starts a
  program with them.
- **Vault-X unreachable?** The app starts with the last encrypted copy on the node.
- **Who read what and when**, with a notification for a new IP address.
- **Replacing** a value keeps the old and the new one side by side, with an overview of the
  machines that still use the old one.
- **Import** an existing `.env`.

The guide for daily use is further down; first the design and what it protects against.

## Design

### What is stored

```
vault account (user)
└── app                      name (readable)
    └── environment          name (readable), environment key (encrypted with your vault key)
        ├── secret           name (encrypted), name index (HMAC)
        │   └── version      value key (encrypted), name + value (encrypted)
        └── machine          name (readable), hash of its login key, expiry date, allowed networks,
            │                its unwrap key (encrypted with the environment key)
            ├── grant        which secrets the machine may read (or: all of this environment)
            ├── key          the value key of a version, encrypted for this machine
            └── read         when, from which IP address, which secrets in which version
```

An app belongs to one user, like the Configs vault. Sharing an app with a team is not part of this
version.

### Keys

Everything below is AES-256-GCM with a random 96-bit nonce, and HKDF-SHA256 to derive keys. Every
ciphertext is bound to its place (the ids of the secret, the version and the machine are
authenticated along), so the server cannot move a ciphertext to another secret or machine unnoticed.

| Key | Made by | Stored as |
|-----|---------|-----------|
| **Environment key** (256 bits, random) | your browser, when you create the environment | encrypted with your vault key (EncString type 2, like the Configs vault); *Replace your vault key* re-encrypts it |
| **Value key** (256 bits, random, a new one for every version of a secret) | your browser | encrypted with the environment key, and once per machine that may read the secret, encrypted with that machine's unwrap key |
| **Machine secret** (256 bits, random) | your browser, when you create the machine | **nowhere**: it is the second half of the token, shown once |
| Login key = HKDF(machine secret, `auth`) | browser and CLI | Vault-X stores only its SHA-256 |
| Unwrap key = HKDF(machine secret, `wrap`) | browser and CLI | encrypted with the environment key, so your browser can give the machine a new secret later without the token |

The token is `vxm_<machine id>_<machine secret>`. The CLI never sends the token: it derives the
login key and sends that (`Authorization: Bearer vxma_…`). What Vault-X receives from a machine
can therefore not decrypt anything.

### Reading

1. The CLI asks `GET /api/v1/app-secrets/pull` with the login key.
2. Vault-X checks: known, not revoked, not expired, the owner's account active, the IP address
   inside the allowed networks. Then it answers with, per granted secret, the current version (and
   the previous one while you are replacing it): the encrypted name and value, and the value key
   encrypted for this machine. It records the read.
3. The CLI derives the unwrap key from the token, opens the value keys and then the values. Only
   then does it overwrite the copy on the node with this answer, still encrypted.

A machine that is only granted three secrets gets the keys of those three and no others: the
choice is enforced by the server *and* by the encryption.

### Vault-X unreachable

The copy on the node is the server's last answer, exactly as it was sent: encrypted, useless
without the token. The CLI falls back to it when Vault-X does not answer, answers with an error that
is not its own refusal (a timeout, a `5xx`, a proxy error page, the plugin turned off) or answers
something that cannot be opened. It says so on stderr and the app starts.

Only Vault-X's own refusal is final, because otherwise revoking would mean nothing: *revoked*,
*expired*, *unknown token* and *IP address not allowed*. After *revoked* the CLI also deletes the
copy.

### Replacing a value

*Replace* makes a new version with a new value key. The previous version stays until you choose
*Remove old value*. In between, the CLI gives the new value (and the old one as `NAME_PREVIOUS` when
asked with `--previous`), and Vault-X shows per machine which version it read last: new, still the
old one (since when), or never. Only the current and the previous version are kept.

### Audit

- The audit log gets every change: apps, environments, secrets (created, replaced, old value
  removed, deleted, imported), machines (created, changed, revoked, deleted), a first read from a
  new IP address and every refused read (revoked, expired, IP address). Never a name or a value of
  a secret: the server does not have them.
- The reads themselves are in their own list per machine (they can come every minute): time, IP
  address, which secrets in which version. Identical reads from the same address on the same day
  are one line with a counter. Kept for 90 days.
- A read from an IP address that a machine never used before is reported through ntfy (with the
  `ntfy` plugin on) and marked on the page until you confirm it. So is a read from an address outside
  the allowed networks: that is a token used somewhere it should not be.

## Threat model

What an attacker gets in each case, and what limits it.

| Who or what | Gets | Does not get | Limits |
|-------------|------|--------------|--------|
| **Someone who reads the database or a backup** | names of apps, environments and machines; how many secrets, their sizes and dates; who read when from where | any name or value of a secret, any token | values and names are encrypted with keys that exist only in your browser and in the tokens |
| **A compromised or malicious Vault-X server** | the same, and the login keys of machines that connect | values, names, tokens | see below: it can withhold, delay or serve the previous value, but not read or forge one |
| **Someone on the network** | nothing with TLS; without TLS the login key and the encrypted answer | values | the CLI warns when the address is `http://` and not this machine itself |
| **Someone who steals a token** (from a node, a CI log, a backup of the node) | the secrets granted to that machine, until you revoke it | other secrets of the environment, other environments, your vault | read-only, expiry date, allowed networks, a notification at the first read from a new IP address, revoke with one click |
| **Someone who steals the copy on the node without the token** | encrypted text | values | the key is only in the token |
| **Someone who is root on the node** | everything that node can read: token, copy, the `.env` you wrote, the environment of the running app | the secrets of other machines | this is the machine itself; give every machine its own token with only what it needs |
| **Someone with your Vault-X session but not your master password** | the list of apps and machines; can revoke and delete | values; cannot create a working token or read a secret | creating, reading and replacing need the unlocked vault |
| **Someone with your master password and second step** | everything | | as for the vault itself |

What a malicious server *can* do, and the answer:

- **Withhold or delay**: refuse to answer, or keep serving what it served before. The app keeps
  running on the copy. A value you replaced may not arrive; the overview then keeps showing that
  machine on the old version.
- **Ignore a revocation**: keep answering a revoked token. That is why revoking goes together with
  replacing: the page lists the secrets a revoked machine could read, and a replaced value gets a
  new key that the revoked machine never receives.
- **Leave out a secret or give the previous value**: possible. It cannot make up a value, swap two
  values or give a machine a secret it has no key for: every ciphertext is authenticated together
  with the id of its secret, version and machine.
- **Serve malicious JavaScript** to the browser of the owner: as for the web vault, the browser
  trusts the page it is served. The Bitwarden apps do not have this weakness; the CLI does not
  either (download it once, check the SHA-256, keep it on the node).

Deliberately not protected:

- **A machine that once read a secret keeps knowing it.** Revoking stops new reads; replace the
  value in the app itself as well.
- **The `.env` the CLI writes is readable text** (mode `0600`, owner only). That is the point of a
  `.env`. `vaultx-secrets run` avoids the file: the secrets only exist in the environment of the
  program.
- **Names of apps, environments and machines are readable** for the server: the audit log and the
  notifications need them. Do not put anything secret in a name.
- **The value of an environment variable is visible to root** and to the same user on the node
  (`/proc/<pid>/environ`).
