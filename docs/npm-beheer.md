# Managing NPM fully from Vault-X

On **NPM > (connection) > Manage NPM** you manage everything in Nginx Proxy Manager without opening the NPM interface:

| Tab | What you can do |
|---|---|
| Proxy hosts | create, edit (domains, target, websockets, block exploits, cache, access list, TLS, custom locations, Advanced), on/off, delete |
| Redirects | redirection hosts with HTTP code, scheme, target domain, preserve path, TLS and Advanced |
| 404 hosts | domains that return a 404, with TLS and Advanced |
| Streams | TCP/UDP forwarding from a port to a host |
| Access lists | users (basic auth) and addresses, Satisfy Any, pass auth |
| Certificates | request Let's Encrypt (HTTP or DNS challenge), upload your own certificate, renew, upload a new file, delete; the ones nobody uses in one go (see below) |
| Security | per proxy host the NPM security settings that are off, and turning them on in one go (see below) |
| Journal | every change with outcome, check, what changed and the full config before; you can recreate a deleted object |

## What Vault-X requires

- **Vault-X may change** is on for the connection.
- The NPM account has *Manage* on proxy hosts, redirection hosts, 404 hosts, streams, access lists and certificates.
- Only owners and admins of the organization see and use this screen (the Advanced config can contain secrets).

## How a change goes

1. **Preview.** Vault-X reads everything live from NPM and shows what it would do, which fields change and the checks.
2. **Checks up front.** Refused, among other things: a domain that already belongs to another host, a certificate or access list that does not exist, unbalanced braces, a stream on a port that is already taken or on 80/81/443, deleting a certificate or access list that is still in use (NPM would allow that and silently open hosts or point them to a non-existent certificate), Satisfy Any on an access list of a host with Authentik forward auth, and deleting hosts that Vault-X published or protected with Authentik (use *Unpublish* and *Remove protection* for that).
3. **Writing via the NPM API** and checking right away whether nginx accepted the config (`meta.nginx_online`).
4. **Check from outside.** Vault-X requests the host like a visitor (via the connection's check address): a proxy host must not return a 5xx if it did not before, a redirect must return the right code and target, a 404 host a 404.
5. **Rollback** on an error: the previous values back, a new object removed again, enabling undone.

Vault-X is never in the request path: it only writes through the NPM API.

## Your Advanced config stays intact

- Blocks between `# >>> vaultx:<name>` and `# <<< vaultx:<name>` (Authentik protection, app publishing) must stay byte for byte; changing them gets a refusal. Exceptions: `vaultx:header-login`, `vaultx:websockets` (the live sync repair on *System status*) and `vaultx:onderhoud` (the maintenance page) may be changed or removed here; their `add_header` lines do not count as protected lines.
- If lines with `auth_request`, the Authentik outpost, `sub_filter` (CSS theme) or `add_header` (security headers) disappear, Vault-X refuses unless you tick **Protected lines may go**.
- If you edit something else on a host, Vault-X only sends the changed fields: it does not touch the Advanced config.
- A custom `location /` in Advanced replaces NPM's location. Vault-X then warns that an access list on that host does not apply to `/`.

## Security per proxy host

The **Security** tab shows the active proxy hosts where one or more of these NPM settings are off:

| Setting | What it does | Ticked in advance |
|---|---|---|
| Force SSL | http is redirected to https | yes |
| HTTP/2 | faster over https, the app notices nothing | yes |
| HSTS | the browser then uses only https for that name for a long time, even if you turn HSTS off later | **no** |
| Block Common Exploits | NPM refuses known attack patterns in the URL | yes |

- The first three only do something with a certificate. A host without certificate gets the label
  *no certificate* and only Block Common Exploits.
- HSTS is never ticked in advance: if you also open an app at home via http with the same name (for
  example without NPM in between), the browser refuses that after HSTS. Only tick it if the name
  always goes over https.
- Block Common Exploits is not ticked in advance on a host with Authentik forward auth without a
  certificate: NPM then refuses a query string with `=http://`, and that is exactly what
  Authentik's sign-in redirect looks like (`?rd=http://…`). Nobody could sign in anymore. The
  preview also warns about it if you tick the option yourself, or if you turn off *Force SSL* on
  such a host (also in the normal edit dialog). With a certificate and forced TLS it is no problem.
- Tick per host what you want, click **Preview for N host(s)** and then **Apply**. Every host goes
  through the same check as a normal change separately: Vault-X only sends the ticked fields, checks
  whether nginx accepts the config and whether the host still answers, and rolls back otherwise.
  Everything is in the journal.
- If a host is like this on purpose, put this in the host's *Advanced*:

  ```nginx
  # vaultx.hardening = nee
  ```

  It then no longer appears in the list, only in the line *On purpose* below it. Disabled hosts do
  not count.

## Certificates nobody uses

On the **Certificates** tab, **Not used** shows the certificates that no proxy host, redirect,
404 host or stream uses. A host that is turned off counts as a user, so its certificate is not in
the list. `?tab=certificate&filter=unused` opens the list directly.

- The order is the order in which you clean up: expired the longest first, then what expires
  first, and a certificate without a date last.
- **Expired certificates are ticked in advance**, the others are not: a valid certificate without a
  host may have been requested a minute ago, or be a wildcard you keep for the next app.
- **Preview for N certificate(s)** asks NPM about every ticked certificate, and **Remove N
  certificate(s)** then removes them one by one. Every certificate goes through the same check as a
  single *Delete*: Vault-X reads NPM again, and a certificate that got a host between the list and
  the removal stays, with the reason next to it (NPM itself would delete it and leave the host
  pointing to a file that no longer exists). Every removal is in the journal.
- A removed certificate does not come back from the journal, because Vault-X never keeps the
  private key: request it again at Let's Encrypt, or upload the file again.

## Maintenance page

**Maintenance…** on a proxy host (also on the application page) temporarily puts the host on a
simple page with your own title and text, instead of the app. Handy during an update or a move of
the app.

- Every visitor gets status **503** with **Retry-After** (15 minutes, 1 hour, 4 hours or 1 day)
  and `Cache-Control: no-store`. Search engines come back later and do not forget the page;
  browsers and apps do not keep the maintenance page.
- Vault-X puts a managed block `vaultx:onderhoud` at the end of the host's *Advanced*, with preview,
  check and rollback like any other change. After applying, Vault-X checks that a visitor gets the
  maintenance page (503 with that Retry-After); otherwise it restores the previous config. *End
  maintenance* removes the block again, the rest of *Advanced* stays as it was.
- The page sits in front of Authentik and in front of an access list: whoever sees it does not
  need to sign in. So put nothing secret in it.
- Let's Encrypt can keep renewing the certificate: `/.well-known/acme-challenge/` simply passes.
- Title and text appear literally on the page: HTML, nginx `$variables` and quotes become text,
  never config. A new line in the text becomes a new line on the page.
- **My own LAN may pass**: visitors from the networks in `VAULTX_LAN_NETWORKS` then simply reach
  the app, so you can test while everyone else sees the maintenance page. nginx knows no networks
  at this level, so Vault-X writes them as a regular expression on the visitor's address. IPv6
  networks longer than /16 (such as `fd12:3456:789a::/48`) cannot be written that way: Vault-X skips
  them, with a warning. Vault-X itself is on your LAN and may see the app itself: check the page with
  your phone without Wi-Fi.
- App monitoring sees a 503 with Retry-After as maintenance, not as an outage: no notice on the
  dashboard. That also applies when the app itself returns such a maintenance page.
- Vault-X refuses a maintenance page for its own host: you could then no longer remove it here.
- API: `GET`, `POST /preview` and `POST /apply` on
  `/api/v1/organizations/{org}/npm-connections/{conn}/hosts/{npm_id}/maintenance` with
  `{"enabled", "title", "text", "retry_after", "lan"}`. The audit log shows `npm_host.maintenance`,
  without title or text (those are in the journal).

## Passwords and keys

- Access lists: an empty password for an existing user keeps the old password (as in NPM). Passwords never go into the journal or the audit log.
- Certificates: the private key and the DNS credentials go straight to NPM. Vault-X never shows the `meta` of a certificate (NPM returns the key in it) and does not store it.
- Let's Encrypt can take up to five minutes; the HTTP challenge only works if the domain reaches this NPM on port 80 from the internet.

## API

`/api/v1/organizations/{org}/npm-connections/{conn}/manage`

- `GET` overview of all objects (for proxy hosts also `hardening`: `missing`, `skip`, `no_cert`); `GET /dns-providers`; `GET /changes?kind=`.
- `POST /{kind}/preview` and `POST /{kind}/apply` with `{"action", "npm_id", "data", "expected_modified_on", "confirm_removals", "verify"}`; `kind` is `proxy_host`, `redirection_host`, `dead_host`, `stream`, `access_list` or `certificate`, `action` is `create`, `update`, `delete`, `enable`, `disable`, `renew` or `upload`.

Tested against a real NPM 2.16 with `e2e/npm_manage_e2e.py` (CI job `npm-e2e`).
