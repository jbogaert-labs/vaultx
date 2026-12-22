# Passkeys and security keys in Vault-X

A passkey or security key (a YubiKey or other FIDO2 key, Windows Hello, your phone, a password
manager) can do four things in Vault-X. You set up each purpose separately and each has its own
rules. This page puts them side by side; the details are in the guide that goes with each.

| Kind | What for | Set up | Works in | Lost? |
|---|---|---|---|---|
| [1. Second step of the Vault-X sign-in](#1-second-step-of-the-vault-x-sign-in) | after your Vault-X password on the login page | your name at the bottom left > *Security keys for password sign-in* | the web interface, when signing in with a password | recovery code, authenticator app or `reset-login-2fa` |
| [2. Second step of the vault](#2-second-step-of-the-vault) | after your master password | *My vault* > *Apps, devices and security* > *Two-step verification* | the web vault and the Bitwarden extension; not the CLI | recovery code, authenticator app or `reset-vault-2fa` |
| [3. Unlocking the vault](#3-unlocking-the-vault-plugin-kluis-passkey) (plugin `kluis-passkey`, off by default) | instead of your master password | *My vault* > *Apps, devices and security* > *Unlock with a passkey* | the web vault, *Notes* and the *Configs vault*; not the Bitwarden apps | your master password always works |
| [4. Passkeys in your vault](#4-passkeys-in-your-vault-for-other-sites-plugin-passkeys) (plugin `passkeys`, on by default) | signing in to other websites | the Bitwarden extension or app stores them with a login | the Bitwarden apps and extension, Vault-X Invuller | they are in your vault, the emergency kit and the export |

If you sign in through Authentik, Authentik itself asks for your passkey: see [And Authentik?](#and-authentik).

## What the first three have in common

The first three are Vault-X's own keys (WebAuthn):

- **Separate per purpose.** A YubiKey you link as second step of the sign-in is not yet a second
  step of the vault: link it there too (Vault-X stores a separate key per purpose). Removing also
  goes per purpose. So you can e.g. use a YubiKey for the vault and Windows Hello for the sign-in.
- **Only on the domain name, over https.** A key is bound to a domain name, the *rp id*: the host
  of `VAULTX_PUBLIC_URL`, or `VAULTX_WEBAUTHN_RP_ID` if you set it (e.g. `example.com` for all
  subdomains). On Vault-X's IP address (e.g. `https://192.168.1.160`) the browser does not offer it:
  use an authenticator app, your recovery code or your master password there. If you change the rp
  id, the existing keys stop working and everyone registers them again, of all three kinds.
- **Checked by `doctor`.** The `passkeys` check (`python -m app.cli doctor --only passkeys`, or
  *System status*) says which name they are bound to, on which addresses they work and how many of
  each kind exist, and warns if something is off. See [bewaking.md](bewaking.md#after-an-update-doctor).
- **Nothing secret on the server.** Per key Vault-X stores the public key, the counter, the name and
  when it was last used ([wat-ziet-de-server.md](wat-ziet-de-server.md)). A different
  `VAULTX_SECRET_KEY` changes nothing about that
  ([backup.md](backup.md#a-different-vaultx_secret_key)).
- **How many.** At most 20 keys per purpose for the second step, and 10 passkeys for unlocking.

## 1. Second step of the Vault-X sign-in

After your Vault-X password the login page asks for the key; only then is there a session.

- **Can**: protect the web interface when you sign in with a password, also from outside. With the
  first key you get a recovery code: keep it outside Vault-X.
- **Cannot**: open your vault (that still needs your master password). Signing in through Authentik
  does not ask for this step; Authentik asks its own second step there.
- **Lost**: sign in with the recovery code or a code from your authenticator app, or an admin runs
  `python -m app.cli reset-login-2fa <username>`. Your password is still required.

More: [accounts.md](accounts.md#security-key-after-the-password).

## 2. Second step of the vault

After your master password the vault asks for the key: the web vault right away, the Bitwarden
extension via a tab on Vault-X (*Use security key*).

- **Can**: protect your vault against someone who knows your master password. *Remember this device
  for 30 days* works as with a code.
- **Cannot**: the CLI (`bw`) knows no security keys. The phone apps open a Vault-X page for it in
  your phone's browser; that has not been tested with the real apps yet. Keep an authenticator app
  or your recovery code at hand there.
- **Lost**: the recovery code (it turns the second step off), a code from your authenticator app,
  or `python -m app.cli reset-vault-2fa <e-mail>`. Your master password is still required.
- Admins see under [*Vaults*](bitwarden.md#vault-overview-for-admins) how many keys a vault
  has, never their names.

More: [bitwarden.md](bitwarden.md#yubikey-other-fido2-keys-and-passkeys-webauthn), and for the
phone [bitwarden-gsm.md](bitwarden-gsm.md#second-step-on-the-phone).

## 3. Unlocking the vault (plugin `kluis-passkey`)

Off by default: an admin turns it on under *Settings > Plugins*. A passkey with the **PRF**
extension opens the web vault, *Notes* and the *Configs vault* without typing your master password,
like *Log in with passkey* in Bitwarden.

- **Can**: unlock with the PIN, fingerprint or face of the passkey, when you are already signed in to
  Vault-X. The second step of the vault is not added then: the passkey and your session already make
  two.
- **Cannot**: unlock the Bitwarden apps, extension or CLI (they ask for your master password), or
  sign you in to Vault-X. A passkey without PRF cannot do it; Vault-X says so when linking. With PRF it
  usually works with a YubiKey 5, Google Password Manager on Android, iCloud Keychain and Windows
  Hello on Windows 11.
- **Linking** asks for your master password and, if it is on, the second step of the vault. Every
  new passkey shows up in the security notices at the top of *My vault*, and via ntfy if that is on.
- **Goes away by itself** when you change your master password, replace the key of your vault,
  someone takes over your vault through emergency access or the vault is emptied: link it again
  afterwards.
- **Lost**: no problem, your master password always works. Remove it in the same card; that works
  without master password.
- **What Vault-X stores**: next to the public key, your user key, wrapped with a key only the passkey
  can produce. Vault-X cannot open it.
- Admins see under [*Vaults*](bitwarden.md#vault-overview-for-admins) how many unlock passkeys
  a vault has, never their names.

More: [bitwarden.md](bitwarden.md#unlocking-with-a-passkey-plugin-kluis-passkey).

## 4. Passkeys in your vault, for other sites (plugin `passkeys`)

On by default. If you create a passkey on a website with the Bitwarden extension or app, it stores
it with the login item in your vault, encrypted like the rest of the item. With it you sign in to
that website, not to Vault-X.

- **Can**: sign in with the Bitwarden apps and extension, and with Vault-X Invuller (from 0.8.0). The
  web vault shows per item which account on which domain, and you can delete one. They go along
  when you share an item with a shared vault, in the emergency kit and in the export.
- **Cannot**: a passkey from your vault does not unlock your vault: that is what kind 3 is for.
- **Lost**: only together with your vault. If you delete one from your vault, also delete it on the
  website itself (in your security settings there).
- **What Vault-X stores**: nothing readable; the key is encrypted in the item and only your browser
  or app signs with it.

More: [bitwarden.md](bitwarden.md#passkeys-plugin-passkeys),
[invuller.md](invuller.md#signing-in-with-a-passkey-from-the-vault-080-plugin-passkeys) and
[bitwarden-gsm.md](bitwarden-gsm.md#passkeys-for-websites).

## And Authentik?

If you sign in through Authentik, Authentik itself asks for your passkey or YubiKey: as second step
or without password. You set that up in Authentik (the stage *WebAuthn / FIDO2 / Passkeys
authenticator setup* to register them, *Authenticator validation* to ask for them). Vault-X stores
nothing of it. *Access* does show which Authentik users have no second factor, and a passkey counts
there: see [toegang.md](toegang.md#who-has-no-second-factor). The Bitwarden apps via Authentik
(plugin `bitwarden-sso`) and unlocking with Authentik in Vault-X Invuller use the same Authentik
sign-in.

## Which one to choose?

- **One thing**: link a YubiKey as second step of the vault (kind 2). That protects the web vault
  and the Bitwarden extension, where your passwords are.
- **Mostly the web interface**: unlocking with a passkey (kind 3) saves typing; your master password
  stays your fallback.
- **Always a fallback**: a second key or an authenticator app, and the recovery code outside Vault-X
  (e.g. on paper). Link new keys on the domain name, not via the IP address.
