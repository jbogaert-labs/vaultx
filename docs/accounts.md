# Regular accounts (signing in without Authentik)

Besides "Sign in with Authentik" you can sign in to Vault-X with a username (or e-mail address)
and a Vault-X password. Handy for someone without an Authentik account, and as emergency access when
Authentik is briefly unreachable.

## How it works

- **Authentik is an addition, not a conversion.** Your regular login (e-mail or username,
  password and second step) always keeps working, also when Authentik is down and also from
  outside (there with a required second step and an ntfy notification, see [lan-login.md](lan-login.md)). Another
  Authentik account (e.g. akadmin) is linked to your account instead of creating a new account
  with it ([authentik.md](authentik.md#several-authentik-accounts-one-vault-x-account)).

- **No open registration.** An instance administrator creates regular accounts through *Users →
  Create account* (username, e-mail, display name, password, optionally administrator).
- **An Authentik account can get a password too.** On the user's page:
  *Access → Set password*. It stays the same account, with the same vault, notes,
  memberships and rights; you can then sign in through Authentik or with the password.
  An administrator can also do this for themselves (click your name at the bottom left).
- **Administrator rights** come from the Authentik group `vaultx-admins` (VAULTX_OIDC_ADMIN_GROUPS) or
  are granted in Vault-X (*Make administrator in Vault-X*). A grant in Vault-X stays
  after an Authentik login; you cannot revoke your own rights.
- **Changing the password**: whoever has a password changes it themselves on their own page (with
  the current password). An administrator can reset any password, or remove the password login
  again for an Authentik account. For a regular account without Authentik that is not possible; deactivate
  it instead.
- **Deactivating** (*Users* > the user > *Deactivate…*) ends all sessions in Vault-X and signs out the
  Bitwarden apps; for someone who signs in through Authentik you can sign them out everywhere there too
  ([toegang.md](toegang.md#also-sign-out-in-authentik-when-deactivating)).
- **Vault and Bitwarden apps** work the same way for regular accounts: activate the vault on
  *My vault*; the account's e-mail address becomes the vault address. The Vault-X password is
  **not** your master password: choose a different password for the vault. The master password
  never leaves your browser, the Vault-X password does (over HTTPS to the server).

## Security

- Passwords are stored as an Argon2id hash in the database.
- No requirements on the password (length, characters or username); it just cannot be empty.
- After 5 wrong passwords in a row (VAULTX_LOCAL_LOGIN_MAX_FAILED) password login for that
  account is locked for 15 minutes (VAULTX_LOCAL_LOGIN_LOCKOUT_MINUTES). Signing in through Authentik keeps
  working; an administrator who resets the password lifts the lockout.
- An unknown username and a wrong password give the same answer, equally fast.
- Every login, wrong password, lockout and password change is in the audit log.
  Attempts with an unknown username are not (otherwise anyone could fill up the log).
- After a password change or reset, the sessions that started with the old password expire
  (your own current session stays). Authentik sessions stay.
- Signing out of a password session does not go through Authentik.
- Second step: register a YubiKey, another FIDO2 key or a passkey on your own user page
  (click your name at the bottom left → *Security keys for the password login*). After that
  the login page asks for the key after your password. See below.
- An administrator with a password but without a second step sees a yellow
  request to set one up at the top of every page (*Set up now* jumps to the right place on your user page,
  *Later* hides the request until you close the browser). Whoever only signs in through Authentik does not get the
  request: Authentik handles MFA there.

## Security key after the password

On your own user page: *Add key or passkey*, enter your password and touch the
key. With the first key you get a **recovery code** once; keep it outside Vault-X.

- Signing in: username and password, then the browser asks for the key. Only then is there
  a session; without the key it stays at "password correct". A wrong answer counts towards
  the same lockout as a wrong password.
- Only works on the Vault-X domain name (the host of `VAULTX_PUBLIC_URL`, or
  `VAULTX_WEBAUTHN_RP_ID`). On the IP address of the CT the browser cannot use the key;
  register an authenticator app for that too (below). Without an app you sign in there with the
  recovery code (which turns the second step off) or you go to the domain name.
- Removing: password plus a registered key, a code from your app or the recovery code.
- Lost both the key and the recovery code: on the CT as root
  `/opt/vaultx/venv/bin/python -m app.cli reset-login-2fa <username>` (see below for the
  environment). The password is still needed.
- Signing in through Authentik does not ask for this step: set up a WebAuthn
  stage in Authentik itself for that (then Authentik asks for your YubiKey). The keys for your vault are set up separately on My
  vault. All kinds side by side: [passkeys.md](passkeys.md).

## Authenticator app after the password

For signing in on the IP address (e.g. `https://192.168.1.160/login?lokaal=1`), where a key
does not work. On your own user page: *Authenticator app for the password login* →
*Link authenticator app*, enter your password, scan the QR code (Authenticator, Aegis, 2FAS, …) and enter a code
to confirm. If this was your first second step, you also get a recovery code.

- Signing in: after the password you enter the six-digit code. A code only works once.
- If you also have a key, you choose on the login page itself: *With my key* or *Code from the
  app*.
- Removing: password plus a code (or the recovery code). The recovery code and
  `reset-login-2fa` also turn the app off.
- This is separate from your vault's authenticator (My vault), which the Bitwarden apps ask for.

On the IP the login page shows no regular Authentik button, because Authentik always sends you back to the
domain name after signing in. If `VAULTX_PUBLIC_URL` is an https domain name, you do see
*Sign in through Authentik (on vaultx.example.com)*: that button explicitly goes to the domain name.

Turn password login off completely: `VAULTX_LOCAL_LOGIN_ENABLED=false`. The login page then only shows
Authentik and existing passwords no longer work (they are kept, though).

## Your sessions: where you are signed in

Your own user page (click your name at the bottom left) has **Active sessions**: every browser where you are
signed in to the web interface, with when you started, by password or Authentik, last active, IP
and browser. *This session* is the browser you are looking from. This applies to all accounts, including those that only sign in
through Authentik.

- **Sign out** on a session signs out only that browser, e.g. a PC you forgot or a phone you
  lost. You have to sign in again there afterwards.
- **Sign out all others** signs out every other browser; this session stays.
- An administrator sees the same list on a user's page, with *Sign out* per session and
  *Revoke all sessions*.
- Your session at Authentik itself stays: whoever signed in through Authentik gets back in
  with one click. To sign out there too: *Access* > *Sessions in Authentik* (see
  [toegang.md](toegang.md#who-is-signed-in-to-authentik)). You sign out the Bitwarden apps and extension under
  *My vault* > *Apps, devices and security* > *Devices*.
- Every sign-out is in the audit log (*Sign out a session*, *End all other sessions*).

## Account recovery: cannot sign in any more

Forgot your password, or lost your security key and recovery code? Then an administrator resets your
account with one command on the server. No e-mail is sent.

**For the user.** The regular login page (with automatic redirect to Authentik:
`/login?lokaal=1`, or directly `/login?herstel=1`) has the link *Forgot your password or cannot
sign in?*. There you enter your username or e-mail address and click *Request recovery code*.
You get a **recovery code** such as `carol@example.com.K7QM-3XPA-9D2F-HJ4N`, with the command
for your administrator next to it. Give the code to your administrator.

- The code belongs to an open request on the server: valid for 24 hours, works once, and a
  new request for the same login invalidates the previous one. The database only holds a
  hash of the secret part. A made-up code (another name, another secret part) does not work.
- Every input gets the same confirmation and a code of the same form: the server does not look up the
  account at request time. So nobody can use it to try out e-mail addresses.
- At most 500 open requests at a time; above that a code is shown but not
  stored (protection against someone filling up the table).

**For the administrator**: paste the code into one command on the Vault-X server (for a
ClusterForge cluster on one of the nodes), as root. The login page shows the full command:

```bash
set -a; . /etc/vaultx/vaultx.env; set +a; cd /opt/vaultx/backend && \
  /opt/vaultx/venv/bin/python -m app.cli reset-account 'carol@example.com.K7QM-3XPA-9D2F-HJ4N'
```

Vault-X looks up the account for the request, shows who it is, when and from which address the code
was requested, and right away the temporary password. Only give that password to the person
themselves: whoever hands in the code has not yet proven to own the account. Without a code it also works
directly: `reset-account --login carol@example.com`.

In one go that:

- creates and shows a **temporary password** (four groups of five characters). It works for
  **one hour** (`--minutes 30` for shorter, at most 7 days) and gives no access by itself: at the
  first login the user must choose their own password right away; only then is there a session.
  Expired? Run the command again;
- removes the **MFA of the Vault-X login**: security keys, passkeys and recovery code;
- turns off the **vault's two-step verification** (authenticator app/TOTP, keys and
  recovery code for the Bitwarden apps), unless you pass `--keep-vault-2fa`;
- revokes **all Vault-X sessions** of the user, including those through Authentik, and lifts a
  lockout after wrong passwords (a deactivated account becomes active again);
- puts everything in the **audit log** (`user.account_reset`, with what was reset and the request
  behind the code; then
  `user.password_change` when the user chooses their own password).

You can choose the temporary password yourself with `--password-stdin`. Hand over the temporary password
in person. After the new password the user lands on their own page, with the request
to set up their security key and their vault's two-step verification again.

**What is not reset: the vault.** Vault-X has two layers:

| Layer | Password | Reset by administrator? |
| --- | --- | --- |
| Vault-X login (these pages, phase 8) | Vault-X password, on the server as an Argon2id hash | Yes, with `reset-account` |
| Vault (My vault, Bitwarden apps) | master password, never leaves the browser | **No** |

The vault is encrypted in your browser with a key from your master password; the server does not know that
key. So an administrator cannot reset the master password without the content being
lost, and `reset-account` never touches it. Whoever has lost their master password can
only create the vault again, without the old items.

Whoever signs in through Authentik recovers their Authentik password and MFA in Authentik. `reset-account`
does give such an account a temporary Vault-X password, as emergency access next to Authentik.

## Emergency access from the command line

If Authentik is down and nobody has a password, you can create an account
or set a password on the server itself. On the Debian container, as root:

```bash
set -a; . /etc/vaultx/vaultx.env; set +a
cd /opt/vaultx/backend
# Password of an existing account (username or e-mail, also an Authentik account):
/opt/vaultx/venv/bin/python -m app.cli set-password alex
# Or a new regular account that is an administrator:
/opt/vaultx/venv/bin/python -m app.cli create-user --username emergency-admin --email emergency@example.com --admin
```

The password is asked twice (without echo). `set-password` also reactivates the account
if it was deactivated. In Docker: `docker compose exec backend python -m app.cli ...`.
