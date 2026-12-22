# Runbook: LDAP login no longer works

For when you can no longer get into an app that signs in through Authentik's LDAP outpost (OPNsense,
TrueNAS, ...), or into Vault-X through the tab **Authentik (LDAP)**. Follow the steps in order; step 1
always gets you in, the rest looks for the cause.

Is Authentik itself down (the web interface does not answer)? Then first
[runbook-authentik-plat.md](runbook-authentik-plat.md).

## 1. Getting in anyway

- **In the app:** open the item **"Break-glass: &lt;app&gt;"** in your vault and log in with that local
  account. It is separate from LDAP and Authentik. OPNsense: also `root` with its own password.
- **In Vault-X:** on the LAN `https://<VIP or node IP>/login?lokaal=1`, tab **Vault-X account**, or from
  outside through *Log in with Authentik* (OIDC, does not use the outpost).

## 2. One person or everyone?

| What you see | Likely cause | Go to |
|---|---|---|
| Everyone, the bind account too (monitoring on the SSO migration page: "does not answer") | Outpost not running, does not reach Authentik or has another token | 3 |
| Everyone, since MFA is required | Flow too strict, or the apps don't send `password;code` | 4 |
| One person | No authenticator, wrong code, not in the group, password just changed | 5 |
| Only over 636 (LDAPS), 389 works | The outpost's certificate expired or not trusted by the app | 6 |

*Test bind* on the SSO migration page (card LDAP outpost) tests the bind account and, if you fill one
in, a regular user. The audit log has `ldap.health` at every switch from working to down. *System
status* (or `python -m app.cli doctor --only ldap` on a node) tells in one go whether the outpost
answers, whether the bind account binds and sees users, and whether Authentik sees the outpost
running, with host name, version and when it last reported.

## 3. The outpost itself

On the host where the container runs (the `docker compose` fragment from *Roll out and status*):

```bash
docker compose ps authentik-ldap
docker compose logs --tail 100 authentik-ldap
```

- **`token invalid` / `403`**: the token in `AUTHENTIK_TOKEN` does not belong (anymore) to the
  outpost, e.g. after *Remove* and setting it up again. Copy the fragment again from *Roll out and
  status* and `docker compose up -d`.
- **`connection refused` / `no such host` to Authentik**: the container does not reach
  `AUTHENTIK_HOST` (DNS, network change, firewall). Test from the host:
  `curl -sI https://authentik.example.com/-/health/live/`.
- **Version**: the image should have the same version as Authentik. After an Authentik update:
  `image: ghcr.io/goauthentik/ldap:<new version>` and `docker compose up -d`.
- In Authentik: *Applications > Outposts*, the outpost "VaultX LDAP-outpost" must have a recent *Last
  seen*.

A bind by hand (replace the base DN; Vault-X shows the bind password under *Show bind password*, which
goes into the audit log):

```bash
ldapsearch -x -H ldap://<outpost-host>:389 \
  -D "cn=vaultx-ldap-bind-<organization>,ou=users,<base DN>" -W \
  -b "<base DN>" "(cn=<user name>)" cn memberOf
```

`Invalid credentials (49)` for the bind account: check in Authentik whether the user
`vaultx-ldap-bind-<organization>` still exists and is active, and whether its app password has not
expired. Since when? Then set up the outpost again from Vault-X.

## 4. Rolling back MFA

Since *Require MFA…* everyone binds with `password;123456` (code from the authenticator app), or
approves a Duo push. If that works for nobody, or you want to go back at once:

**With Vault-X:** SSO migration page > LDAP outpost > *Second factor at LDAP login* > *Restore previous
flow*. Vault-X restores the previous bind flow and removes its own flow, stages and policy.

**Without Vault-X** (Vault-X down, or you can't get in):

1. Authentik admin > *Applications > Providers* > **VaultX LDAP** (or with a number) > *Edit*.
2. Set **Bind flow** back to `default-authentication-flow` (or the flow from
   `VAULTX_AUTHENTIK_LDAP_BIND_FLOW` if you changed that) and click *Update*.
3. Wait a minute (the outpost fetches its config) or `docker compose restart authentik-ldap`.
4. Later, when Vault-X works again: the card then says the provider is no longer on Vault-X's flow. Click
   **Clean up Vault-X's flow**: that removes the flow `vaultx-ldap-mfa-<organization>`, its stages and
   the policy `vaultx-ldap-mfa-<organization>-geen-serviceaccounts`, and leaves the bind flow you chose.
   After that *Require MFA…* works again.

## 5. One person

- **No authenticator** in Authentik while MFA is required: refused. Have the person add an
  authenticator (*Settings > MFA devices*) through Authentik's web interface.
- **Code refused**: the clock of the phone or of the outpost host is behind. A code is valid for 30
  seconds; `timedatectl` on the host. An Authentik recovery code also works after the `;`.
- **Not in the group**: only members of `vaultx:<organization>` (or the chosen groups) can bind. Check
  the bindings of the application `vaultx-ldap-<organization>` in Authentik.
- **Password just changed, or just added to the group**: the outpost works *cached* and only knows the
  change after its next refresh (a few minutes). Faster: `docker compose restart authentik-ldap`.
- **Account locked or disabled** in Authentik: *Directory > Users*, look at *Active* and that user's
  *Events* (*Events > Logs*, filter on `login_failed`).
- **Vault-X itself (tab Authentik (LDAP))**: after 5 wrong attempts wait 15 minutes
  (`VAULTX_LDAP_LOGIN_MAX_FAILED`, `VAULTX_LDAP_LOGIN_LOCKOUT_MINUTES`).

## 6. Certificate (LDAPS on 636)

The outpost uses the certificate set on the provider in Authentik (*Certificate* on the LDAP
provider). Expired, or a different name than the app uses: the app refuses the connection.

```bash
openssl s_client -connect <outpost-host>:636 -servername <name in the app> </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -enddate
```

Choose a valid certificate for the provider in Authentik, or temporarily set the app to 389 (only on a
trusted LAN). OPNsense: *System > Access > Servers*, the outpost's CA certificate must be under
*System > Trust > Authorities*.

## See also

- Setup, monitoring and MFA: [ldap-outpost.md](ldap-outpost.md)
- Authentik down: [runbook-authentik-plat.md](runbook-authentik-plat.md)
- Rolling back SSO per app: [sso-migratie.md](sso-migratie.md)
