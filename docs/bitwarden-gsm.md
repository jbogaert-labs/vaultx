# The Bitwarden app on your phone (Android and iPhone)

Vault-X works with the official **Bitwarden Password Manager** app for Android and iPhone, just as
with the extension and the CLI. The app talks to Vault-X directly. Your items are stored encrypted on your
phone, and only your master password (or your PIN or fingerprint on that device) opens them.

What you read below applies to both. Where Android and iPhone differ, it says so.

## Before you start

- **Vault activated**: first choose a master password on *My vault* in Vault-X. Creating a vault
  from the app ("Create account") is not possible: the vault belongs to your Vault-X account.
- **The domain name, not the IP address**: use the https address behind Nginx Proxy
  Manager as server URL, e.g. `https://vaultx.example.com` (it is also on *My vault* > *Connect a
  Bitwarden app*). On the IP address Vault-X has a self-signed certificate, which your phone does not
  trust as is. A security key or passkey as second step does not work there either
  (see [bitwarden.md](bitwarden.md#yubikey-other-fido2-keys-and-passkeys-webauthn)).
- **Reachable from outside**: at home and on the road it is the same address. The stricter rules for
  signing in from outside in the web interface (second step required, or Authentik only) do not apply
  to the Bitwarden apps. There your master password, your vault's second step and the
  lockout after 10 wrong attempts protect you (see [lan-login.md](lan-login.md)).

## Signing in

1. Install *Bitwarden Password Manager* from the Play Store or the App Store. *Bitwarden
   Authenticator* is another app: it only makes codes.
2. On the login screen, choose **Self-hosted** under *Logging in on*. Enter the Vault-X address
   under *Server URL*, without a path, and tap *Save*. Leave the *Custom
   environment* fields empty. Vault-X does not need a *Certificate* (a client certificate).
3. Sign in with your e-mail address and master password.
4. If you set up a second step on *My vault*, the app then asks for the code from your
   authenticator app. With *Remember me* your phone skips that for 30 days. A recovery code also works
   as a code, but then turns the second step off (see
   [bitwarden.md](bitwarden.md#two-step-verification)).
5. Then turn on unlocking with a PIN or your fingerprint or face in the app. That stays on
   your phone; Vault-X does not see it.

Your phone then shows up under *My vault* > *Apps, devices and security* > **Devices**, with the
version the app reports. If it is **older than tested**, update the app if something does not work.
At the top of *My vault* there is also the notice **New device signed in**, with the IP address.

Buttons you see in the app that Vault-X does not know:

- *Enterprise single sign-on*: works with the
  *Bitwarden apps through Authentik* plugin, see [Signing in through Authentik](#signing-in-through-authentik-plugin-bitwarden-sso).
- *Log in with device*: works with the *Log in with device* plugin, on a phone that signed in
  before. Another device (e.g. the Vault-X web vault) approves after comparing the
  fingerprint phrase; the phone fetches the answer itself. Without the plugin the app does not show the button.
  The other way round, the phone app approves requests from your other devices: with the *Push notifications on
  phone* plugin you get a notification for them, otherwise you see them when you open the app. See
  [bitwarden.md](bitwarden.md#login-with-device-plugin-inloggen-met-apparaat).
- *Create account*: the server refers to Vault-X.

## Second step on the phone

- **Code from an authenticator app** (Aegis, 2FAS, Google Authenticator, Bitwarden
  Authenticator, …): works as in the extension. On the phone that is the safe choice.
- **Security key or passkey** (YubiKey with NFC, a passkey from your phone): for this the app opens
  Vault-X's `/webauthn-mobile-connector.html` in your phone's browser. That has not been
  tested with the real apps yet. So keep an authenticator app or your recovery code at hand as well.
- If you change the second step (add or remove something, or a login with the recovery code),
  *Remember me* expires on all devices, including your phone. The app then asks for a code again.

## Passkeys for websites

The app can store and use your passkeys for websites if you choose it as the service for
passwords and passkeys:

- **Android 14 or newer**: *Settings* > *Passwords, passkeys and accounts* > choose
  Bitwarden (the menu name differs a bit per brand).
- **iPhone with iOS 17 or newer**: *Settings* > *General* > *AutoFill &
  Passwords* > turn on Bitwarden.

A passkey you create on your phone is stored encrypted with the item in your Vault-X vault. The extension,
Vault-X Invuller and the web vault (plugin *Passkeys*) know it then too. They are for signing in to websites,
not for opening the app itself: that still needs your master password.

## Autofill

- **Android**: in the app *Settings* > *Autofill*: turn on Bitwarden's autofill
  service, and if your keyboard supports it, *Inline autofill*.
- **iPhone**: the same place as for passkeys: *Settings* > *General* > *AutoFill
  & Passwords* > Bitwarden.

Which login belongs to which site or app follows from the item's URIs, as in the extension.

## Syncing without push

The extension, the desktop app and the web vault hear about a change at once, through a WebSocket to
Vault-X (see [bitwarden.md](bitwarden.md#live-sync)). The app on your phone does not: with Bitwarden, live
notifications go through Google's and Apple's push notifications, over the Bitwarden relay. Vault-X
only uses that relay with the *Push notifications on phone* plugin, which is off by default (see
[Push notifications](#push-notifications-plugin-push)). Without that plugin:

- The app syncs when you sign in and regularly while it is unlocked.
- **Sync now**: in the app *Settings* > *Other* > *Sync now*.
- **Pulling down** in the vault only works once you turn on *Allow sync on refresh*
  in the same place.
- What you save **on your phone** goes to Vault-X at once, and the extension and the desktop app get it
  live. The other way round, from your PC to your phone, the app only sees it after a sync.

## Push notifications (plugin push)

With the **Push notifications on phone** plugin (`push`) the app on your phone hears about a change at once, like the
extension. After every change Vault-X sends a short notification to the Bitwarden relay, which passes it on via
Google (Android) or Apple (iPhone) to your phone. The app then fetches the item from Vault-X itself.
The plugin is **off** by default: then nothing goes to Bitwarden.

Turning it on (an instance administrator):

1. Request a free **installation id and
   key** at [bitwarden.com/host](https://bitwarden.com/host/). The form asks for an e-mail address and a *Data Region*: *bitwarden.com (United
   States)* or *bitwarden.eu (European Union)*. You do not need a Bitwarden account for it.
2. Turn on the *Push notifications on phone* plugin in Vault-X (*Settings > Plugins*, group Vault).
3. *Integrations* > **Push notifications on phone (Bitwarden relay)**: the same region, the installation id and
   the key > **Test connection** > *Save*. Without ClusterForge or the web interface you can also use
   `VAULTX_PUSH_REGION` (1 US, 2 EU), `VAULTX_PUSH_INSTALLATION_ID` and
   `VAULTX_PUSH_INSTALLATION_KEY` (see [integraties.md](integraties.md)).
4. **Sign out and back in on your phone** in the Bitwarden app. The app only reports its push token when
   signing in or when it changes, and Vault-X used to throw it away.
5. On *My vault* > *Devices* your phone then shows **push**. Test it: change an item in the
   extension or the web vault, and within a few seconds it is on your phone.

What goes to Bitwarden:

- **Per phone**: its own random id (not the one of the device in Vault-X), the app's push token,
  the device type and the id of your account in Vault-X (also a random id).
- **Per change**: the kind (item, folder, Send, sign-out), the id of that item or folder and a
  date. Never names, e-mail addresses, website addresses or content.
- An error or a slow relay never holds up a change: Vault-X sends after saving, with a
  5-second timeout, and the app also syncs without a notification.

Signing out:

- If you sign out the phone on *My vault* > *Devices*, it disappears from the relay at once. The relay cannot
  notify one specific device: the app notices at its next contact with Vault-X.
- With **Sign out everywhere**, a new master password, deleting your vault or a deactivated
  account, the app first gets one more push notification to sign itself out; then the phone disappears from
  the relay.
- If you turn the plugin off, Vault-X no longer sends anything to Bitwarden. Another installation id or
  region: the phones register again by themselves at the next change.

Not working?

- Only the apps from the **Play Store** and the **App Store** (also through Aurora Store) get
  push notifications. A build from F-Droid or another store does not.
- Do not block `firebaseinstallations.googleapis.com` (Pi-hole, AdGuard, a DNS filter): Android
  needs it.
- The Vault-X nodes must reach `identity.bitwarden.com` and `push.bitwarden.com` (or the `.eu` addresses)
  over https. `python -m app.cli doctor --only push` and *System status* (check `push`)
  say whether Bitwarden accepts the id and key, how many phones are registered and whether the last
  attempt on that node succeeded.
- Region EU and still an HTTP error from the relay: Vaultwarden uses
  `https://api.bitwarden.eu` as relay for the EU. Put that in `VAULTX_PUSH_RELAY_URI` then.
- No **push** next to your phone: sign out and in once more. The audit log shows *Push notifications
  requested by a phone app* (`vault.device.push`) when the app reported its token.

## Without a connection

The app keeps an encrypted copy of your vault. Without a connection to Vault-X (airplane mode,
Vault-X or NPM down) you can view, copy and fill in items. Adding or changing something needs a
connection: the app is read-only then, as with Bitwarden itself.

## Signing in through Authentik (plugin `bitwarden-sso`)

With the **Bitwarden apps through Authentik** plugin (*Settings > Plugins*, off by default) the app can
also sign in through Authentik:

1. Server URL as above (the domain name: Authentik does not work on the IP address).
2. On the login screen, tap **Enterprise single sign-on**.
3. The app fills in the SSO identifier itself (`vaultx`). If it asks for it, type `vaultx`.
4. The app opens Authentik. After signing in you go back to the app.
5. Unlock with your **master password** (and your vault's second step, if you have one). After that
   PIN, fingerprint or face work as always.

This only works with an Authentik account linked to your Vault-X account, and with a vault. If it
fails, the app says why. More explanation and the security: [bitwarden.md](bitwarden.md#signing-in-via-authentik-plugin-bitwarden-sso).

### Why the regular login stays the default

Without the plugin the app signs in with your e-mail address, master password and your vault's second step,
directly at Vault-X (`/identity/connect/token`). That keeps working with the plugin on too. That is
deliberate:

- **Local login always keeps working.** If Authentik is down, or something is wrong with an
  Authentik provider or with NPM, your vault on your phone just keeps working (see
  [runbook-authentik-plat.md](runbook-authentik-plat.md)). An app that is already signed in does not
  need Authentik afterwards, even with the plugin.
- **Your master password is needed anyway.** It opens your items, on your phone itself. Authentik does not know it
  and must not know it. Even after *Enterprise single sign-on* it is still needed to
  unlock: Authentik only replaces the first step.
- **No forward auth on the Vault-X host.** If you put Authentik in front of Vault-X in NPM, the app
  can no longer sign in or sync (see
  [authentik.md](authentik.md#never-forward-auth-for-vault-x-itself)). Vault-X refuses that itself too.
- **Authentik does stay in charge of your account.** On every request from the app Vault-X checks whether your
  account is still active. If it is deactivated, the app on your phone stops at once (see
  [bitwarden.md](bitwarden.md#authentik-stays-in-charge)).

## Phone lost or replaced

- **Sign out**: *My vault* > *Apps, devices and security* > *Devices* > **Sign out** on your
  phone. At the next contact with Vault-X the app is signed out, and *Remember me* expires. The copy on
  the device stays encrypted with your master password. With
  [push notifications](#push-notifications-plugin-push) the phone also disappears from the relay at once.
- If you fear someone knows your master password, change it on *My vault*. That signs out all
  devices; with push notifications the app on your phone hears about it at once.
- **The authenticator app was on that phone**: sign in with the recovery code as the code, or have an administrator
  turn off the second step (see [bitwarden.md](bitwarden.md#two-step-verification)).
- **New phone**: simply sign in again as above. Sign out the old one.

## Not working?

| What you see | What you do |
|---|---|
| *An error has occurred* or no connection | Check the server URL: `https://`, the domain name, no path. Open that URL in your phone's browser, also on mobile data. `python -m app.cli doctor` (check `proxy`) or *System status* shows what is in between. |
| Certificate error | You are using the IP address or an address without a valid certificate: use the NPM domain name. |
| Login refused | Check the audit log (`vault.login`). Is your vault activated and your account active? After 10 wrong attempts the vault is closed for 15 minutes. |
| The app asks for a code every time | *Remember me* expires when the second step changes or when your phone was signed out. |
| A change from your PC is not there yet | Normal without push notifications, see [Syncing without push](#syncing-without-push): *Sync now*. With the plugin: see [Push notifications](#push-notifications-plugin-push). |
| The app misbehaves after an update | If *My vault* shows it as **older than tested**, update it. If it is newer than what Vault-X tests, look at [bitwarden.md](bitwarden.md#keeping-up-with-compatibility). |
