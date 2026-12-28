# Getting started

For whoever just got an account on Vault-X. The first steps take about ten minutes. The same checklist
is at the top of *My vault* (**Getting started**); it disappears once everything is done, or with
**Hide** (only in that browser).

## 1. Sign in

Open the address of Vault-X that your administrator gave you and sign in the way they told you: with
the button of your identity provider (Authentik), or with your email address and your Vault-X password.

The language and dark or light are under your name, at the bottom of the menu. Both follow your
account to every browser.

## 2. Activate the vault

*My vault* > choose a **master password** > **Activate vault**.

- Your browser derives your keys from it. Vault-X never sees the password and therefore cannot recover
  it: write it down and keep it safe (or make an emergency kit, step 6).
- A long sentence works well. Vault-X imposes no rules.

## 3. Connect the browser extension or an app

So that your logins are filled in for you.

- **Vault-X Invuller**, the browser extension of Vault-X: *Browser extensions* in the menu offers the
  download for your browser. See [Browser extension](extension.md).
- **The official Bitwarden apps, extensions and CLI** work too: when signing in choose
  **Self-hosted**, fill in the server URL shown at *My vault* > *Apps, devices and security* (for
  example `https://vaultx.example.com`) and sign in with your email address and master password.

Every device appears in the list on *Apps, devices and security*, where you can sign it out again. A
new device also shows as a security notice at the top of *My vault*.

## 4. Turn on two-step verification

*My vault* > *Apps, devices and security* > **Two-step verification**: an authenticator app (TOTP), a
security key or a passkey (a key or passkey only works on the domain name, not on an IP address). Keep
the recovery code you get. From then on the apps and the web vault ask for the second step on a new
sign-in.

## 5. Set up emergency access

*My vault* > *Items* > **Emergency access…**: choose a trusted person with their own vault on this
Vault-X, a waiting time and what they may do (view, or also take over). When that person asks for
access, you get a notice and you can refuse until the waiting time is over.

## 6. Make an emergency kit (recommended)

*My vault* > *Items* > **Emergency kit…**: an encrypted export for a USB stick plus a sheet to print.
With it you do not lose everything if the server is ever gone.

## Bring your passwords along

*My vault* > *Items* > **Import…** reads an export of Vault-X or Bitwarden (`.json`, or `.zip` with
attachments) and a CSV file with passwords from Edge, Chrome, Firefox, Safari, Bitwarden, KeePassXC,
KeePass, 1Password, LastPass, Proton Pass, Dashlane, NordPass or RoboForm. A CSV from another program
works too when its first line names the columns; the window then says which column it uses for
what. Everything happens in your browser; what is already in your vault stays. Delete the CSV file
afterwards: every password is readable in it.

## Finding your way

- **The menu** is in groups: *Personal* (your vault, notes, configs, links and the browser
  extensions), *Apps & access*, *People* and *Administration*. Which pages you see depends on your
  role and on the plugins your administrator turned on. A click on the name of a group folds it; your
  browser remembers that.
- **Go to**: `Ctrl+G` (`Cmd+G` on a Mac), or **Go to…** at the top of the menu, opens a picker for
  every page and for your apps. Type a few letters and press Enter.
- **My apps** lists the apps your identity provider lets you into, one click to open. Search by name
  or address, and click the star of an app to keep it first, in every browser.
- **Health** (*My vault* > *Items*) shows weak, reused and leaked passwords.
- **Sends** share a password or a file with someone who has no account.

## More

- [FAQ](faq.md)
- [Security](security.md) and [Privacy](privacy.md)
