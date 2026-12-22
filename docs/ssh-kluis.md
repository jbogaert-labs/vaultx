# SSH vault (plugin `ssh-kluis`)

SSH keys belong in the vault, not loose in `~/.ssh`. The Bitwarden apps already store them as an
item of the kind **SSH key**; with the *SSH vault* plugin you also create, read and link them in the
Vault-X web vault. Like every vault item, an SSH key is encrypted in your browser: Vault-X only sees
encrypted text.

## Creating a new key

*My vault* > **+ New** > **SSH key**, give it a name and click **Create key**:

- **Ed25519** (recommended): short, fast and what ssh-keygen creates by default today.
- **RSA 4096**: for older devices that do not know Ed25519 (old switches, NAS devices).

The browser creates the key with WebCrypto, in the `ssh-keygen` format (OpenSSH, without
passphrase: the vault already encrypts it). The public key gets the item's name as comment, e.g.
`ssh-ed25519 AAAA… Proxmox key`. You put that line on the server in `~/.ssh/authorized_keys`; the
*Copy* button next to **Public key** does the clipboard work.

## Storing an existing key

Paste the private key under **Private key**. Vault-X reads:

| Format | The first line contains |
|---|---|
| OpenSSH (ssh-keygen, Bitwarden) | `BEGIN OPENSSH PRIVATE KEY` |
| PKCS#8 | `BEGIN PRIVATE KEY` |
| PKCS#1 (old RSA keys, `ssh-keygen -m PEM`) | `BEGIN RSA PRIVATE KEY` |
| SEC1 (old ECDSA keys) | `BEGIN EC PRIVATE KEY` |

Kinds: Ed25519, RSA and ECDSA (P-256, P-384, P-521). Vault-X fills in the **public key** and the
**fingerprint** (`SHA256:…`, the same as `ssh-keygen -l` shows) by itself; they are then fixed, so
they always match the private key.

Not supported:

- **A key with a passphrase.** The vault already encrypts; remove the passphrase from a copy and
  paste that: `cp ~/.ssh/id_ed25519 /tmp/k && ssh-keygen -p -N "" -f /tmp/k`, and delete `/tmp/k`
  afterwards. If one ended up in the vault anyway (via a Bitwarden app or an import), the agent asks
  for the passphrase (see below).
- **PuTTY keys (`.ppk`).** Convert them with PuTTYgen first: *Conversions* > *Export OpenSSH key*.
  The agent converts a `.ppk` that reached the vault via another app by itself.
- **FIDO keys (`sk-ssh-ed25519@openssh.com`).** Those stay on your security key.

## Linking to a login

Under **Belongs to**, choose the login(s) of the server(s) the key is on, e.g. *Proxmox root*. That
login then shows the key under **SSH keys**, and the other way round; a click opens the other item.
Give the login a website `ssh://user@host` (or `ssh://host:2222`) to show where the key is used;
without a user, the username of the login applies.

The link is a custom field `vx:login` with the id of the login, so the Bitwarden apps simply keep it
(they show it as a custom field). A key can belong to several logins.

## The agent: vaultx-ssh-agent

`vaultx-ssh-agent` is an SSH agent with the keys from your vault. ssh, git, scp and rsync ask it for
a signature, as they ask `ssh-agent`, but the private keys never touch the disk: the agent signs in
like a Bitwarden app, decrypts on your device and keeps the keys in memory only. It is a single file
for Node.js 20 or newer, without installation.

1. Download `vaultx-ssh-agent.mjs`: *My vault* > *Apps, devices and security* > **SSH agent**
   (served at `/ssh/vaultx-ssh-agent.mjs`), or build it: `cd obsidian-plugin && npm ci && npm run build`.
2. `node vaultx-ssh-agent.mjs start --server https://vaultx.example.com --email <you>`. It asks for
   your master password (and the code of your authenticator app; Vault-X then remembers the device
   for 30 days) and shows the keys:

   ```
   vaultx-ssh-agent 0.2.1: 2 keys from your vault, only in memory.
     Proxmox key  ssh-ed25519          SHA256:exTD…  root@192.168.1.5
     NAS key      ecdsa-sha2-nistp384  SHA256:C5Jb…
   Agent: /run/user/1000/vaultx-ssh-agent.sock
     export SSH_AUTH_SOCK=/run/user/1000/vaultx-ssh-agent.sock
   SSH config: /home/you/.config/vaultx-ssh/ssh_config (1 host)
     put at the top of ~/.ssh/config: Include "/home/you/.config/vaultx-ssh/ssh_config"
   Locks after 8 hours without a signature. Stop: Ctrl+C.
   ```

   The agent speaks English or Dutch, following `LC_ALL` or `LANG`.
3. Keep the window open (or use `tmux`). After that `node vaultx-ssh-agent.mjs start` is enough: it
   remembers server and e-mail address.

**Verifying and updating.** The download shows the version and the **SHA-256** (from
`/ssh/versie.json`); compare with `sha256sum vaultx-ssh-agent.mjs` (macOS `shasum -a 256`, Windows
`Get-FileHash`). If your Vault-X has a newer agent, it says so at start and then every day, with the
download and the sha256. `node vaultx-ssh-agent.mjs --version` shows the version and whether your
Vault-X (the remembered server, or `--server`) has a newer one; without an answer within 5 s,
everything simply continues.

Every signature appears as a line in the window, e.g. `Signed with "Proxmox key": SSH login as
root` or `…: git signature`. An item the agent cannot use is listed under *Skipped*, with the
reason.

**Keys with a passphrase.** If a key in the vault has a passphrase, the agent asks for it at start
in the terminal: `Passphrase for "<item>":`, without showing what you type. After a wrong
passphrase it asks again (three times); Enter skips the key. The passphrase stays in memory only and
never goes to Vault-X; the agent keeps the opened key until it stops, even if the vault changes in
the meantime. Without a terminal (systemd, `nohup`) it asks nothing, and neither for a key with a
passphrase that only arrives later (a prompt would block fetching): those are listed under
*Skipped* with what to do. It reads OpenSSH (`ssh-keygen -N`, also with `-Z aes256-cbc` or
`-Z aes256-gcm@openssh.com`) and PEM (PKCS#8, `ssh-keygen -m PEM`). For `chacha20-poly1305` it gives
an error: remove the passphrase as above.

**PuTTY keys (`.ppk`, version 2 and 3).** The agent converts them by itself, in memory only: without
a passphrase right away, with a passphrase after the prompt above. A damaged `.ppk` (the Private-MAC
does not match) or version 1 is listed under *Skipped*; convert it with PuTTYgen.

**The ssh_config.** Every login with a website `ssh://user@host:port` and a linked key becomes a
`Host` block with the name of the login: `ssh proxmox-root` (or `ssh 192.168.1.5`) then picks user,
port and key by itself, and asks the agent for it (`IdentityAgent`), even without `SSH_AUTH_SOCK`.
`IdentitiesOnly yes` makes ssh offer only that key, so a server with `MaxAuthTries` does not refuse
because the agent holds many keys. On disk (in `~/.config/vaultx-ssh/`, readable only by you) there
are only public keys (`keys/<item-id>.pub`), the ssh_config and `agent.json` with server, e-mail
address, device id and the remember token of the second step. No ssh_config wanted:
`--no-ssh-config`.

**Changes** in your vault (a new key, another login) arrive every 5 minutes (`--interval`). If the
agent runs in the background, `kill -HUP <pid>` fetches right away; in a terminal it stops when you
close the window. If Vault-X is briefly unreachable, the agent keeps working with the keys in memory.

**Stopping and locking.** Ctrl+C wipes the keys. After 8 hours without a signature the agent locks
itself (`--lock-after <hours>`, `0` = never). The agent also stops when *SSH vault* is turned off in
the plugins, or when you sign the device out in *My vault* > *Devices* (it is listed there as
`vaultx-ssh-agent (<hostname>)`). Adding or removing keys through `ssh-add` is not possible: they
only come from the vault. `node vaultx-ssh-agent.mjs logout` forgets everything on this device.

**Signing git commits with SSH.** `git config --global gpg.format ssh` and
`git config --global user.signingkey ~/.config/vaultx-ssh/keys/<item-id>.pub`: git has `ssh-keygen`
ask the agent for the signature.

**Windows.** The agent listens on `\\.\pipe\openssh-ssh-agent`, where ssh and git from OpenSSH for
Windows look by default. First turn off the *OpenSSH Authentication Agent* service (PowerShell as
administrator: `Stop-Service ssh-agent; Set-Service ssh-agent -StartupType Disabled`), or choose your
own pipe with `--socket \\.\pipe\vaultx-ssh-agent` and point `$env:SSH_AUTH_SOCK` at it. Git for
Windows uses its own ssh; make it use the one from Windows with
`git config --global core.sshCommand C:/Windows/System32/OpenSSH/ssh.exe`.

All options: `node vaultx-ssh-agent.mjs --help`. The code is in `obsidian-plugin/src/sshcli.ts`
(command), `sshagent.ts` (agent protocol), `sshvault.ts` (keys from the vault), `sshdecrypt.ts`
(passphrases and `.ppk`) and `sshconfig.ts`; `frontend/vite.config.ts` builds it along with the web
interface.

## Plugin off

*Settings* > *Plugins* > *SSH vault* off: SSH items keep existing and stay visible as in Bitwarden,
but the web vault creates no new keys and the link shows as a plain custom field again. A running
`vaultx-ssh-agent` stops at the next check and wipes its keys; a new one does not start. Nothing is
deleted from the vault.
