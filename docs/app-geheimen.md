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
| Login key = HKDF(machine secret, `machine/auth:<machine id>`) | browser and CLI | Vault-X stores only its SHA-256 |
| Unwrap key = HKDF(machine secret, `machine/wrap:<machine id>`) | browser and CLI | encrypted with the environment key, so your browser can give the machine a new secret later without the token |

Every HKDF label starts with `vaultx/app-secrets/v1/`. The browser and the CLI share one
implementation of this (`frontend/src/appsecrets/crypto.ts`), and the backend tests open the same
test vectors (`frontend/src/appsecrets/vectors.json`) with another library, so the three cannot
drift apart unnoticed.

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
  `ntfy` plugin on) and marked on the page until you confirm it. The very first read of a machine is
  the exception: that is the machine you just set up, so it only gets a line in the audit log. An
  IPv6 `/64` counts as one place.
- A read from an address outside the allowed networks is refused and reported too: that is a token
  used somewhere it should not be. So is a read with an expired or a revoked token (the first one per
  address and day).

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

## Using it

### In the web interface

*App secrets* in the menu (after an administrator turned the plugin on). The page asks for your
master password: the secrets are encrypted with the key of your vault.

1. **New app**, for example `nextcloud`, and **Add environment**, for example `production`. Every
   environment has its own key, secrets and machines.
2. Tab **Secrets**: **Add secret** (the name is the environment variable on the machine: letters,
   digits and `_`), or **Import .env**: choose the file or paste it. The file is read in your browser.
   You first see what will happen per line (new, same value, replace) and which lines were skipped.
   A name that already exists with another value is *replaced*: the old value stays next to it.
3. Tab **Machines**: **New machine**. Give it the name of the server, container or script, choose
   *all secrets* (also the ones you add later) or a list, how long the token is valid (at most 365
   days) and, if you want, the IP addresses or networks it may read from (`192.168.1.20`,
   `10.0.0.0/24`, IPv6 too). The **token is shown once**, with the commands for that machine. Vault-X
   does not keep it: lost means revoking and creating a new one.
4. Tab **Activity**: which machine read what, when and from where.

Later on:

- **Replace** (per secret): make the new password at its source first, so that both work there,
  then put the new value in Vault-X. The row shows *old value still valid* and, per machine, whether
  it has the new value, still the old one (and since when) or never read it. **Remove old value**
  when everyone is over; the dialog names the machines that are not.
- **Renew** a token: only the expiry date moves, the token stays the same and nothing changes on the
  machine. A token that expires within 14 days is marked on the page, the command says so on every
  run, and with the plugin *Expiry overview* it is on that page too, with reminders through ntfy (for
  the tokens of instance administrators, like everything there).
- **Revoke** a token: it is refused from that moment. The page then lists the secrets that machine
  could read, each with a *Replace* button, because whoever has the token may also have the copy.
- **Change** a machine: its name, what it may read and its networks. The token stays the same.
- A read from an IP address a machine never used before shows as a notice on top of the environment
  until you press *That is expected*.

### On the machine

`vaultx-secrets` is one file for Node.js 20 or newer. Download it from the page (*On the machine*,
served at `/secrets/vaultx-secrets.mjs`, with its SHA-256 in `/secrets/versie.json`) or build it:
`cd obsidian-plugin && npm ci && npm run build`.

```sh
install -m 0755 vaultx-secrets.mjs /usr/local/bin/vaultx-secrets
install -m 0600 /dev/null /etc/nextcloud.token      # then paste the token into it
export VAULTX_SECRETS_URL=https://vaultx.example.com
export VAULTX_SECRETS_TOKEN_FILE=/etc/nextcloud.token

vaultx-secrets status                  # which machine, until when, which names; no values
vaultx-secrets run -- ./start.sh       # the program gets the secrets as environment variables
vaultx-secrets env --out /srv/nextcloud/.env     # a .env with mode 0600, replaced in one step
vaultx-secrets get DB_PASSWORD         # one value, for a script
eval "$(vaultx-secrets env --format shell)"      # into the current shell
```

The token comes from a file (`--token-file`, `VAULTX_SECRETS_TOKEN_FILE`) or from the environment
variable `VAULTX_SECRETS_TOKEN`. It is never accepted on the command line, because it would show in
the process list, and `run` does not pass it on to the program.

**systemd**: the secrets only exist in the environment of the service, and systemd gives the copy
its own directory.

```ini
[Service]
User=nextcloud
StateDirectory=nextcloud-secrets
Environment=VAULTX_SECRETS_URL=https://vaultx.example.com
Environment=VAULTX_SECRETS_TOKEN_FILE=/etc/nextcloud.token
ExecStart=/usr/local/bin/vaultx-secrets run -- /usr/bin/php /srv/nextcloud/worker.php
```

**Docker**: write the file just before starting, or start the program inside the container with
`run`. A container forgets its own disk, so keep the copy on a volume (`VAULTX_SECRETS_CACHE`),
otherwise it has nothing to fall back on after a restart.

```sh
vaultx-secrets env --format docker --out /run/nextcloud.env && docker run --env-file /run/nextcloud.env …
```

`env` formats: `dotenv` (default, quotes where needed), `docker` (no quotes, as `--env-file` wants
it, so a value with a line break is refused), `shell` (`export NAME='…'`) and `json`.

### When Vault-X is unreachable

After every successful read the command keeps the answer of Vault-X as a copy, **still encrypted**:
only the token opens it. The copy is `<directory>/<machine id>.json`, mode `0600`. The directory is
`--cache-dir`, else `VAULTX_SECRETS_CACHE`, else systemd's `StateDirectory=`, else
`/var/lib/vaultx-secrets` for root and `~/.local/state/vaultx-secrets` for another user.

| What happens | The command |
|--------------|-------------|
| No answer, a time-out (`--timeout`, default 10 seconds), a `5xx`, a proxy error page, a redirect, the plugin turned off, an answer that does not open | uses the copy, says so on stderr with the age of the copy, and the app starts |
| The same, and there is no copy yet (first start) | stops with exit code 4: there is nothing to start with |
| Vault-X answers *revoked* | stops with exit code 3 and deletes the copy |
| Vault-X answers *expired*, *unknown token* or *IP address not allowed* | stops with exit code 3; the copy stays for when it is allowed again |

`--offline` does not ask Vault-X at all, `--no-cache` keeps and uses no copy, and `--max-age HOURS`
refuses a copy that is older. Without `--max-age` a copy of any age is used: an app that starts with
an old password is better than an app that does not start. While Vault-X is unreachable the command
cannot know that a token was revoked or has expired in the meantime; it only warns when the expiry
date in the copy has passed.

Exit codes: `0` fine, `1` error, `2` wrong use, `3` refused by Vault-X, `4` Vault-X unreachable and
no usable copy, `5` no secret with that name. `run` gives the exit code of the program (`127` not
found, `126` not executable).

## Good to know

- **An app belongs to one user.** There is no sharing with a team in this version.
- **Nothing is pushed.** A machine gets the current values when it reads: at the next start of
  `run`, or the next time you call `env`. A running program keeps what it started with.
- **Limits**: 500 secrets and 100 machines per environment, 64 kB per value, a token at most 365
  days (renewable).
- **Plugin off** = the page and every address of it answer 404 and nothing runs. Machines then keep
  starting from their copy, because for them that is the same as Vault-X being unreachable. The data
  stays; turning the plugin on again brings everything back.
- **Resetting an account** (`app.cli reset-account`) does not revoke machine tokens: they do not log
  in as the user and cannot read the vault. Revoke them on the page if the machines are suspect too.
- **Replace your vault key** ([sleutelrotatie.md](sleutelrotatie.md)) re-encrypts the environment
  keys along. Tokens and copies keep working.
- **Media sync** ([media-sync.md](media-sync.md)) does not carry App secrets to the other instance.
- **Backups**: App secrets are in the database, so in every backup of it, encrypted as described
  above.
- Reads older than 90 days are removed from *Activity*. The audit log follows its own retention.

## For developers

| What | Where |
|------|-------|
| Tables (migration 0093) | `backend/app/models/app_secrets.py` |
| Owner API, under `/api/v1/me/app-secrets` (session + vault) | `backend/app/api/v1/app_secrets.py`, `backend/app/services/app_secrets.py` |
| Machine API, `GET /api/v1/app-secrets/pull` (login key of the machine) | the same files |
| Keys and formats, shared by the web interface and the CLI | `frontend/src/appsecrets/crypto.ts`, `dotenv.ts` |
| Page | `frontend/src/pages/AppSecrets.tsx`, `frontend/src/appsecrets/` |
| CLI | `obsidian-plugin/src/vaultx-secrets.ts`, `secretscli.ts`, `secretsclient.ts` |
| Tests | `backend/tests/test_app_secrets.py`, `frontend/src/appsecrets/*.test.ts`, `obsidian-plugin/src/secretscli.test.ts`, `e2e/app_secrets_e2e.py` (browser, real server and the real command) |

The server refuses a change that would leave a machine without a key: a new secret or a new version
must carry the value key for exactly the machines that may read it (`409 app_secrets_changed`
otherwise; the page then reloads, so a second try works with the current list of machines).

A refusal of the machine API is `{"error": "<code>", "detail": "…"}` with one of
`machine_token_invalid` (401), `machine_token_revoked` (401), `machine_token_expired` (401) or
`machine_ip_not_allowed` (403). The CLI treats only these four as final.
