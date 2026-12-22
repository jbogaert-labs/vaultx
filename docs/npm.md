# Connecting Nginx Proxy Manager

Vault-X reads the proxy hosts from Nginx Proxy Manager (NPM) and fills the
**application catalogue** with them: which applications run, on which domain, and how
you get in (through Authentik or not). By default Vault-X only **reads**.
Managing everything in NPM itself (hosts, certificates, access lists, streams): see
[npm-beheer.md](npm-beheer.md).
If you turn on writing on the connection, an administrator can have Vault-X
**put Authentik protection on a host or remove it** (section 5): Vault-X first shows
what it changes, checks the host afterwards and restores the previous
config on an error.

On top of that Vault-X can also create the **Authentik side** itself
(provider, application, access, outpost; section 6), so protecting is one step.

Vault-X can also **publish a new app**: create the proxy host itself,
protect it with Authentik and put it in the catalogue, and unpublish it
again. See [publish.md](publish.md).

Tested against NPM 2.16.0 and Authentik 2026.8.3 (CI starts a real NPM and a real
Authentik on every push, see `e2e/npm_e2e.py`, `e2e/npm_write_e2e.py`
and `e2e/authentik_npm_e2e.py`).

## 1. An NPM account for Vault-X

Create a separate account in NPM under *Users*, for example
`vaultx@example.com`:

| Permission | Value | Why |
| --- | --- | --- |
| Visibility | **All Items** | With "Created Items Only" Vault-X only sees hosts this account created itself |
| Proxy Hosts | **View Only**, or **Manage** if Vault-X may set Authentik protection or publish apps | |
| Certificates | **View Only** to pick a certificate in "Publish app" | Vault-X never passes on the keys |
| Rest | Hidden | NPM includes the access list (name, "Satisfy Any") with the host |

So only filling the catalogue (as for the SSO migration) is read-only: *All Items* and *View
Only*. *Manage NPM* (redirects, streams, 404 hosts, access lists, certificates) needs *Manage*
on the parts you want to change from Vault-X; without those rights NPM refuses, not
Vault-X.

Tested like this on NPM 2.16.0. With *View Only* NPM refuses every write attempt, even
when writing is on in Vault-X.

Do **not** put two-step verification on this account: Vault-X signs in without a code. If you
accidentally use an account with 2FA (e.g. your own administrator account), *Test connection* says
that you need a separate account without 2FA. Protect the account with a long random
password. NPM revokes tokens after a password change; then change the password
in Vault-X too.

## 2. Creating the connection

**Fastest, with an empty catalogue:** for an instance administrator the *Catalogue* (and the
SSO migration page) shows the block *Fill the catalogue from Nginx Proxy Manager*; the same form
is always under *Integrations* > *Nginx Proxy Manager*, with *Test connection* before you save. Fill in the management URL
(e.g. `http://192.168.1.5:81`), the e-mail address and the password of the account from step 1.
Vault-X first tries to sign in (on an error nothing is saved), creates the
organisation *Thuis* if needed, saves the connection as *NPM* and syncs right away. After that the
sync keeps the catalogue up to date every `VAULTX_NPM_SYNC_INTERVAL_MINUTES` (default 15). API:
`GET /api/v1/setup/status` and `POST /api/v1/setup/npm`.

With more settings (write permission, outpost, check address): **NPM → Connect NPM**, or through the API:

```bash
curl -X POST https://vaultx.example.com/api/v1/organizations/$ORG/npm-connections \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"name": "Homelab NPM", "base_url": "http://192.168.1.10:81",
       "identity": "vaultx@example.com", "secret": "..."}'
```

- `base_url` is NPM's **management port** (81 by default), not port 80/443.
  Vault-X must be able to reach it: if Vault-X runs in Docker, use the
  host's IP address or a shared Docker network, not `localhost`.
- The password is stored encrypted with AES-256-GCM (key
  derived from `VAULTX_SECRET_KEY`) and never returned, not in the audit log either.
- A connection belongs to one organisation. Owners and administrators of that
  organisation manage it; regular members see the connection and the catalogue.

Then **Read again now** (on the NPM page, the connection itself or under
*Integrations*). Next to the button is the last read: time, result
or error message. If NPM returns 0 proxy hosts, the NPM account is probably not allowed to
see them: set *Proxy Hosts* to *All Items, View* in NPM and
read again; you do not have to wait for the next interval. Every active
connection is also read automatically, every 15 minutes by default (`VAULTX_NPM_SYNC_INTERVAL_MINUTES`, 0 = off).
With several Vault-X nodes that is safe: a database lock per connection
prevents double work.

## 3. What Vault-X derives

Per proxy host:

| What | How |
| --- | --- |
| Application and type | Label `vaultx.app` / `vaultx.type`, otherwise recognised by the subdomain, the forward host (container name) or a typical port (Grafana, Home Assistant, Jellyfin, Proxmox, Paperless, Nextcloud, ...). If that fails, the subdomain becomes the name. |
| Sign-in | Label `vaultx.auth`, otherwise **Authentik forward auth** if there is an active `auth_request` to the outpost (in *Advanced* of the host or of a custom location), otherwise **NPM access list** if one is attached, otherwise *unknown*. |
| Status | *Protected* (through Authentik: forward auth, OIDC, SAML, headers), *Restricted* (access list or own login), *Open* (`vaultx.auth = none`), *Unknown*, *Offline* (host disabled or nginx error in NPM), *Gone* (host no longer in NPM). |

And these warnings:

| Code | Meaning |
| --- | --- |
| `satisfy_any` | Forward auth plus an access list with "Satisfy Any": an allowed IP address skips the Authentik check. Authentik explicitly advises against this. |
| `custom_root_location` | *Advanced* contains its own `location /`. NPM then leaves out its default location, and with it the access list and websocket headers. Use the official Authentik pattern: `auth_request` in a **custom location `/`**. |
| `nginx_offline` | NPM reports an nginx error for this host; it is offline. |
| `forward_auth_not_authentik` | There is an `auth_request`, but not to an Authentik outpost. |
| `no_tls`, `tls_not_forced` | No certificate, or HTTP is not redirected to HTTPS. |
| `label_invalid`, `label_unknown` | A `vaultx.*` label with an unknown key or value. |

### Labels

NPM has no labels. Put them as comments in the *Advanced* field of the
proxy host or of a custom location. nginx ignores comments.

```nginx
# vaultx.app = Grafana
# vaultx.auth = oidc          # forward_auth, oidc, saml, header, access_list, app, none
# vaultx.type = grafana
# vaultx.tags = monitoring, ops
# vaultx.description = The team's dashboards
# vaultx.ignore = true        # do not put in the catalogue
# vaultx.hardening = nee      # do not manage on the Security tab of NPM
```

The example from the original brief, `grafana.domain.be` with `# vaultx.auth = oidc`,
gives in the catalogue:

```json
{"host": "grafana.domain.be", "app": "Grafana", "auth": "oidc", "status": "protected"}
```

(in the API: `hosts[0].domain_names[0]`, `name`, `auth_method`, `status` on
`GET /api/v1/catalog`).

## 4. Catalogue and sync together

- A new host automatically gets a catalogue item with *update automatically* on.
  On every sync, name, type, URL, sign-in, tags and description then follow NPM.
- If you change an item in Vault-X, *update automatically* goes off and
  your choice stays. You can turn it back on on the detail page.
- If you delete an item, the matching hosts are *ignored*, so the
  next sync does not bring it back. On the connection's page you turn a host
  back on with **Include again**.
- If a host disappears from NPM, Vault-X keeps it as *gone*.
  If it comes back (same NPM id), the link restores itself.
- You can also add items without an NPM host (e.g. a SaaS service).

Every sync, every change and every refused attempt goes into the
organisation's audit log (`npm.sync`, `npm_connection.*`, `npm_host.updated`, `application.*`).

## 5. Putting Authentik protection on a host

On a connection's page, every host without Authentik has the button
**Protect with Authentik**, and hosts Vault-X protected have **Remove
protection**. Vault-X then puts the [official Authentik pattern for
NPM](https://docs.goauthentik.io/add-secure-apps/providers/proxy/server_nginx/)
in the host. Several hosts at once: see [Several hosts at once](#several-hosts-at-once).

### Beforehand

1. **In Authentik**: a *Proxy Provider* in forward auth mode for the domain
   (*single application* with the host's external URL, or *domain level*),
   with an application, and assigned to an outpost. If you choose an outpost on the connection,
   Vault-X creates this itself (section 6). Without a provider
   the outpost does not answer with a sign-in; the check afterwards then fails
   and Vault-X rolls back.
2. **On the connection** (*Edit*):
   - Turn on **Vault-X may change proxy hosts in this NPM** (off by default), and
     give the NPM account *Proxy Hosts: Manage*.
   - **Authentik outpost, as seen from NPM**: the address on which nginx in the
     NPM container reaches the outpost, without a path. For the embedded outpost that is
     the Authentik server, e.g. `http://authentik-server:9000` on a shared
     Docker network or `http://192.168.1.20:9000`.
   - **NPM check address** and the ports: where Vault-X reaches NPM's proxy ports
     (80/443) to check a host. Empty = the host of the
     management URL. Vault-X sends the domain name along as Host header and SNI, so DNS
     does not have to point to NPM.

### What Vault-X changes

- In *Advanced* of the host, after what is already there: `proxy_buffers`,
  `proxy_buffer_size` and `port_in_redirect off` (only if they are not there
  yet), `location /outpost.goauthentik.io` and `location @goauthentik_proxy_signin`.
- At the start of every custom location: `auth_request` to the outpost and the
  `X-authentik-*` headers (username, groups, entitlements, email, name, uid)
  to the application. If the host has no custom location `/`, Vault-X
  creates one with the same forward host, port and scheme. NPM itself copies
  the host's access list and websocket settings into it.
- Everything is between
  `# >>> vaultx:authentik (beheerd door VaultX, niet met de hand wijzigen)` (Dutch for "managed by VaultX, do not edit by hand") and
  `# <<< vaultx:authentik`. A location Vault-X created carries
  `# vaultx:created-location`. **Remove protection** removes exactly those blocks
  and locations again; what you wrote yourself stays.
- Vault-X never puts its own `location /` in *Advanced*: then NPM leaves out its
  default location, and with it the access list.

### Checks beforehand

Vault-X first shows a preview: the steps, the config before and after, and what
blocks it. It refuses when:

| Code | Why |
| --- | --- |
| `write_disabled` | Writing is off on the connection. |
| `no_outpost_url` | No outpost URL set. |
| `already_protected`, `already_managed` | The host already has Authentik (by hand or by Vault-X). |
| `foreign_auth_request` | There is already an `auth_request` to something else; nginx allows one per location. |
| `outpost_location_exists`, `custom_root_location` | *Advanced* already has an outpost location or its own `location /`. |
| `satisfy_any` | Access list on "Satisfy Any": an allowed IP address would skip Authentik. |
| `syntax`, `location_invalid` | Unbalanced braces or a location without a path in the existing config. |
| `host_disabled`, `nginx_offline` | The host is disabled or already offline in NPM. |

And it warns (`no_tls`, `tls_not_forced`, `app_has_login` for an app
that already signs in through OIDC/SAML itself, `no_probe` for a host with only
wildcard domains, `block_exploits_http` when *Block Common Exploits* is on for
a host reachable over http: NPM then refuses the sign-in redirect
`?rd=http://…` with 403, seen against NPM 2.16.0).

### Running, checking, rolling back

1. Vault-X reads the host again. If it changed in NPM since the preview, it
   stops.
2. It requests the host without a session (check beforehand). If that fails, it
   stops, unless you untick *Check*.
3. It writes the new config to NPM. NPM tests it with `nginx -t`; on an
   error NPM takes the host offline and Vault-X immediately restores the previous config.
4. Check afterwards: after protecting, a visitor without a session must get a
   redirect to `/outpost.goauthentik.io/start`. A 5xx or anything
   else means rolling back. After removing there may be no new 5xx.
5. If rolling back fails too, the previous config is in the journal,
   to restore by hand.

Only one change runs per host at a time, also with several Vault-X nodes.
A change that stays *in progress* for more than 10 minutes (e.g. Vault-X
restarted) becomes *interrupted*; then check that host in NPM.

Every attempt is in the journal **Changes by Vault-X** on the connection's
page (administrators only: it contains the full config) and in the
audit log as `npm_host.protect` / `npm_host.unprotect`, with outcome *success*,
*failure* or *denied*.

Limits:

- Whoever changes the same host in NPM between steps 1 and 3 gets overwritten:
  NPM has no conditional update. That window lasts as long as the
  check beforehand, usually less than a second.
- If Vault-X cannot reach the host (only wildcard domains, or NPM
  unreachable on the check address), you can run without a check.
  Vault-X then only rolls back if nginx refuses the config.

### Several hosts at once

Tick the hosts in the list (or all with the box at the top; only hosts Vault-X can
protect have a checkbox) and choose **Protect ticked hosts**. The dialog:

- asks once who may get in (if there is an outpost on the connection, see section 6);
  that access applies to every host;
- shows the preview per host: *ready to protect*, with the warnings, or *cannot*
  with the reason (the same checks as for one host). Vault-X skips a host that cannot;
- then protects the hosts **one by one**, each with the same steps, check and
  rollback as for one host. If the check fails for a host, Vault-X only rolls back that
  host and continues with the next; it does not touch the other hosts;
- shows the outcome per host and the total at the bottom (protected, rolled back, manual work needed,
  skipped).

**Stop after this host** finishes the host Vault-X is working on and skips the rest; closing the
dialog does the same. Hosts that did not succeed stay ticked for a new
attempt. Every host gets its own row in the journal and in the audit log
(`npm_host.protect`), as for one host. There is no separate API path: the dialog uses the same
GET and POST on `.../hosts/{host}/protection` per host.

## 6. Creating the Authentik side automatically

If you choose an outpost on the connection under **Create the Authentik side automatically**,
**Protect with Authentik** also does this in Authentik, before Vault-X
changes NPM:

1. a **proxy provider** `VaultX: <domain>` in mode *Forward auth (single
   application)*, with `https://<domain>` as external URL (or `http://` if the
   host has no certificate) and Authentik's default flows;
2. an **application** with the name from the catalogue and slug `vaultx-<domain>`;
3. the **access** you choose in the preview (see below);
4. putting the provider on the chosen **outpost**.

Then Vault-X puts the config in NPM and checks it with the real outpost: a
visitor without a session must go to Authentik. An outpost only loads a new
provider after a few seconds (measured against Authentik 2026.8.3: 7 to 11
seconds); that is why Vault-X keeps trying for up to a minute. If the check fails, or a
step in Authentik, Vault-X rolls back both sides: the previous config in
NPM and what it created in Authentik. **Remove protection** cleans up what Vault-X created in Authentik
after the change in NPM; what was already there stays.

### Access

| Choice | Bound Authentik groups |
| --- | --- |
| Members of this organisation (default) | `vaultx:<org>`, `vaultx:<org>:<role>` and `vaultx:<org>/<team>[:<role>]` |
| Members of team *X* | `vaultx:<org>/<x>` and `vaultx:<org>/<x>:<role>` |
| All Authentik users | no binding (everyone with an account) |

The `vaultx:` prefix follows `VAULTX_OIDC_GROUP_PREFIX`, the same convention as
for memberships (docs/authentik.md). If there is no matching
group at all, Vault-X refuses: create the group, or choose *All
Authentik users*. Whoever is not a member gets "Permission denied" from Authentik after
signing in.

### Changing access

On a host Vault-X protected, **Change access** is next to *Remove
protection*. Choose who may still get in (organisation, a team or all Authentik users);
the preview shows which groups are added and which are removed. Vault-X then only changes
the group bindings on the application it created itself, nothing in NPM:

- first the new bindings, only then removing the old ones: the application is never briefly
  without a binding (then everyone with an account could get in);
- bindings Vault-X did not make (a policy, a user, a group you bound yourself
  in Authentik) stay. If you then choose *All Authentik users*, Vault-X
  says those bindings still restrict access;
- then Vault-X reads the bindings back. If a step fails or something does not match, it rolls
  everything back as it was. If that rollback fails too (e.g. the token may not remove
  bindings), Vault-X says which binding got stuck and it stays Vault-X's:
  as soon as the permission is there, the same choice cleans it up;
- the dialog opens on the current access and checks it right away: the same choice
  puts it right if someone removed a Vault-X binding in Authentik in the meantime, or if
  a team only got a group later.

If Vault-X reused an application that was already in Authentik, you change the access
there (Applications > the application > *Policy / Group / User Bindings*). In the audit log:
`npm_host.access`, with from which to which access and the groups. Needed in Authentik:
`authentik_policies.view_policybinding` and `authentik_policies.delete_policybinding`
(they are in the role from `deploy/authentik/vaultx-rechten.yaml`); if they are missing, the
preview says so and Vault-X changes nothing.

### Existing providers

- There is already a provider with the same external host: Vault-X uses it. If it
  has no application yet, Vault-X creates one; if it is not on the
  outpost, Vault-X puts it there. On removal Vault-X only rolls back those
  steps; the provider itself stays.
- A *domain level* provider on the outpost already covers the domain (cookie domain):
  Vault-X creates nothing.
- A provider in *proxy* mode for that domain: Vault-X refuses.

### Setting up

1. **Service account in Authentik.** Create a role with only these global
   permissions, a group with that role and a service account in that group, and an
   API token (*Directory → Tokens*, intent *API*) for that account:

   | Permission | Why |
   | --- | --- |
   | `authentik_providers_proxy.view_proxyprovider`, `add_proxyprovider`, `delete_proxyprovider` | Find, create and clean up providers |
   | `authentik_core.view_application`, `add_application`, `delete_application` | Create and clean up the application |
   | `authentik_core.view_group` | Find groups for the access |
   | `authentik_policies.add_policybinding` | Bind a group to the application |
   | `authentik_outposts.view_outpost`, `change_outpost` | Put the provider on the outpost |
   | `authentik_flows.view_flow` | Find the default flows |

   Exactly this list is tested (the e2e test creates such an account). Do not use a
   superuser token: with that Vault-X can do anything in Authentik. Faster: the blueprint
   `deploy/authentik/vaultx-rechten.yaml` creates the role, the group and the
   service account with these permissions and those of the other features
   ([toegang.md](toegang.md#vault-x-permissions-in-authentik)).
2. **In Vault-X**: *Integrations* (left menu) > *Authentik API*: fill in URL and token,
   *Test connection*, *Save* ([integraties.md](integraties.md)).
   Or on the server: `VAULTX_AUTHENTIK_API_TOKEN=<token>` and, if Authentik does not
   run on the host of `VAULTX_OIDC_ISSUER`, `VAULTX_AUTHENTIK_API_URL`. Choose other flows with
   `VAULTX_AUTHENTIK_AUTHORIZATION_FLOW` and `VAULTX_AUTHENTIK_INVALIDATION_FLOW`
   (slugs).
3. **On the outpost in Authentik**: fill in `authentik_host` with the public URL
   of Authentik (for the embedded outpost it is empty). That is where the
   outpost sends a browser to sign in. Vault-X warns if it is empty.
4. **On the connection** (*Edit*): choose the outpost. The list comes live from
   Authentik.

Limits:

- The provider covers one domain. If the host has several, Vault-X
  warns: on the other domains the outpost returns an error.
- An outpost's provider list is read and written back immediately;
  whoever changes the same outpost in Authentik at the same moment can be
  overwritten.
- If you delete the NPM connection, the Authentik objects stay. Remove
  the protection first if you want them gone.
- The audit log (`npm_host.protect` / `npm_host.unprotect`) and the journal show
  per change which provider, application and groups Vault-X created,
  rolled back or cleaned up.

## API

| Method | Path | |
| --- | --- | --- |
| GET | `/api/v1/catalog?organization_id=&q=&status=` | Catalogue across all visible organisations |
| POST, GET, PATCH, DELETE | `/api/v1/organizations/{org}/applications[/{id}]` | Catalogue items |
| GET, POST | `/api/v1/organizations/{org}/npm-connections` | Connections |
| GET, PATCH, DELETE | `/api/v1/organizations/{org}/npm-connections/{id}` | |
| POST | `/api/v1/organizations/{org}/npm-connections/{id}/sync` | Read now (502 if NPM fails) |
| GET | `/api/v1/organizations/{org}/npm-connections/{id}/hosts` | Discovered hosts |
| PATCH | `/api/v1/organizations/{org}/npm-connections/{id}/hosts/{host}` | `{"ignored": true}` |
| GET | `/api/v1/organizations/{org}/npm-connections/{id}/hosts/{host}/protection?action=protect` | Preview: checks, steps, config before and after |
| POST | `/api/v1/organizations/{org}/npm-connections/{id}/hosts/{host}/protection` | `{"action": "protect", "expected_modified_on": "...", "verify": true}`; answers with the change and its status (`applied`, `rolled_back`, `rollback_failed`, `refused`) |
| GET | `/api/v1/organizations/{org}/npm-connections/{id}/hosts/{host}/protection/access?access=team:ops` | Preview: change the access of a protected host (groups, steps, checks); without `access`, check the current access |
| POST | `/api/v1/organizations/{org}/npm-connections/{id}/hosts/{host}/protection/access` | `{"access": "team:ops"}`; `status` = `applied`, `unchanged`, `rolled_back`, `rollback_failed` or `refused` |
| GET | `/api/v1/organizations/{org}/npm-connections/{id}/changes?host_id=` | Journal |
| GET | `/api/v1/organizations/{org}/authentik/outposts` | Proxy outposts in Authentik, to choose on a connection |

Authentik side: the connection has `authentik_outpost_pk` (empty = create nothing in
Authentik). The preview and the run take `access`: `organization`
(default), `team:<slug>` or `all`; the preview returns in `authentik` what
Vault-X does in Authentik, the journal in `authentik` what it did.

Publishing and unpublishing an app: see the API table in
[publish.md](publish.md).

Full schemas at `/api/docs` (administrators, with `VAULTX_API_DOCS=true`).

## See also

You create access lists in [npm-beheer.md](npm-beheer.md); an OIDC provider instead of forward
auth through [autologin.md](autologin.md) or the [SSO migration](sso-migratie.md).
