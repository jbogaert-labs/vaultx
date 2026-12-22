# Getting started with your vault

For whoever just got an account on Vault-X. The same checklist is at the top of *My vault* (**Getting
started**); it disappears once everything is done, or with **Hide** (only in that browser).

## 1. Activate the vault

*My vault* > choose a **master password** > **Activate vault**.

- Your browser derives your keys from it. Vault-X never sees the password and therefore cannot recover
  it: write it down and keep it safe (or make an emergency kit later, step 5).
- A long sentence works well. Vault-X imposes no rules.

## 2. Connect a Bitwarden app or extension

Vault-X works with the official Bitwarden apps, extensions and CLI.

1. Install the extension (Edge, Chrome, Firefox) or the app.
2. When signing in choose **Self-hosted** and fill in the server URL shown at *Apps, devices and
   security* (e.g. `https://vaultx.example.com`).
3. Log in with your email address and master password.

The device appears in the list on that tab; you can sign it out there too. You also see a new device
as a security notice at the top of *My vault*. See [bitwarden.md](bitwarden.md).

## 3. Turn on two-step verification

*Apps, devices and security* > **Two-step verification**: an authenticator app (TOTP) and/or a
security key or passkey (only on the domain name, not on the IP address). Keep the recovery code you
get. After that the apps and the web vault also ask for the second step on a new sign-in. Which
passkey is for what: [passkeys.md](passkeys.md).

## 4. Set up emergency access

*Items* > **Emergency access…** > a trusted person with their own vault on this Vault-X, a waiting
time and what they may do (view, or also take over). When that person asks for access, you get a
notice and can refuse until the waiting time is over. See
[bitwarden.md](bitwarden.md#emergency-access).

## 5. Emergency kit (recommended)

*Items* > **Emergency kit…**: an encrypted export for a USB stick plus a sheet to print. With it you
don't lose everything if the server is ever gone.

## After that

- Import existing passwords: in the Bitwarden web vault or CLI (`bw import`), or a Vaultwarden
  export; see [bitwarden.md](bitwarden.md#importing).
- *Items* > **Health** shows weak, reused and leaked passwords; the web vault checks for leaks by
  itself once a day (notice via ntfy on a new leak).
- **Sends** to share a password or file with someone without Vault-X.
- On a server that uses Vault-X Invuller: [invuller.md](invuller.md).
