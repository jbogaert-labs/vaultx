# Vaultwarden security advisories of 2026, checked against Vault-X

Vault-X speaks the same Bitwarden API as Vaultwarden. What went wrong at Vaultwarden is therefore a
good checklist for Vault-X. Below is every Vaultwarden security advisory in 2026, up to and including
**1.37.5 (1 November 2026)**, with why Vault-X is (not) affected.

Checked on **8 December 2026** against `main` after #273 (backlog 153), again after #286 (backlog
166, see GHSA-69q9-v8p6-xvx3), and the SSO advisories of 1.36.0 once more after #303 (backlog 180):
since then the Bitwarden apps can sign in via Authentik. Bitwarden's own advisories are in
[bitwarden-meldingen-2026.md](bitwarden-meldingen-2026.md). Sources: the
[Vaultwarden releases](https://github.com/dani-garcia/vaultwarden/releases) and the GitHub Advisory
Database (search for the GHSA number). Vaultwarden keeps the details of the advisories of 1.37.4 and
1.37.5 private until there is a CVE number. For those only the subject is known, and that whole part
of Vault-X was checked.

## In short

- **No advisory affects Vault-X directly.** For each advisory below it says why, with the place in
  the code.
- **Two improvements from 1.37.3 are in Vault-X too:** *remember 2FA* expires on every change of the
  second step (#268), and prelogin has a limit per IP address (#269).
- **Many advisories are about parts Vault-X does not have**, which keeps the attack surface small:
  - e-mail as second step;
  - *log in with another device* (auth requests);
  - an API key per organization, policies and import via Directory Connector;
  - Bitwarden's event log API;
  - invitations by e-mail, groups and the manager role;
  - `/ciphers/organization-details` and purging a shared vault.
- **SSO for the Bitwarden apps** Vault-X does have since #300 (plugin `bitwarden-sso`, off by
  default). The SSO advisories of 1.36.0 were therefore checked again: not vulnerable, see below.
- **One design choice to know** is under GHSA-69q9-v8p6-xvx3 (1.37.4): a stored organization key
  stays when someone only drops out of their Authentik group. If an admin removes them from the
  organization in Vault-X, the key does go (#277).

## 1.35.0 to 1.35.5 (February to April)

| Advisory | About | Vault-X |
|---|---|---|
| CVE-2026-27801 (GHSA-v6pg-v89r-w8wr), 1.35.0 | Protected actions (viewing the API key, deleting the vault) without a working limit on wrong codes | **Not vulnerable.** Every protected action requires the master password, and a change of the second step, adding a factor or viewing the personal API key in the web vault also that second step. Every wrong attempt counts towards the same lockout as signing in from an app (`VaultService._verify_master`, `_verify_second_factor`). |
| CVE-2026-26012 (GHSA-h265-g7rm-h337), 1.35.3 | `/ciphers/organization-details` gave every member all items of the organization | **Not applicable:** that endpoint does not exist. `/sync` and the web vault give a member only the items in collections they have access to (`Access.cipher_perm`). Owners and admins see everything. |
| CVE-2026-27898 (GHSA-w9f8-m526-h7fh), 1.35.4 | `PUT /ciphers/{id}/partial` on someone else's item | **Not vulnerable.** A personal item only if it is yours, an organization item only with access to one of its collections. Otherwise 404. |
| GHSA-h4hq-rgvh-wh27 and GHSA-r32r-j5jq-3w4m (CVE-2026-27803, CVE-2026-27802), 1.35.4 | A *manager* changes collections, or their permissions, without manage rights on them | **Not applicable:** Vault-X has no manager role. Only an owner or admin of the organization with a confirmed key can create, change and delete collections and set their access (`_manager_with_key`). The *manage* checkbox per collection gives no extra rights on the server. |
| CVE-2026-43914 (GHSA-c5rv-q295-7w4g), 1.35.4 | `/two-factor/send-email-login` checked the password without a limit on attempts | **Not applicable:** Vault-X has no e-mail as second step. Every place that checks the master password counts towards the lockout, as with 1.35.0. |
| GHSA-937x-3j8m-7w7p, 1.35.5 | A not yet confirmed owner could purge the whole shared vault | **Not applicable:** purging a shared vault does not exist. Whoever is not confirmed yet has no organization key and sees or manages nothing (`access_for` requires membership and key). *Empty vault* only wipes your own items: an organization item belongs to no user (database rule `one_owner`). |
| GHSA-569v-845w-g82p, 1.35.5 | Linking a group of organization A to a collection of organization B | **Not vulnerable.** Access to a collection can only go to a team of the same organization or to a member of it (`_set_access`). The collection must also belong to that organization (`_collection`). |
| CVE-2026-43911 (GHSA-6j4w-g4jh-xjfx), 1.35.5 | Refresh tokens stayed valid after a new security stamp | **Not vulnerable.** A new master password (also via emergency access) and *Sign out everywhere* revoke every device. The refresh token is bound to the device and then stops working. Every access token is checked on every request against the security stamp and the device. |
| CVE-2026-31835 (GHSA-x7g7-cgx5-jhx2), 1.35.5 | WebAuthn: key data changed before the signature was verified | **Not vulnerable.** Counter and *last used* are only updated after a valid signature (`WebAuthnService.verify`). Every challenge works once. |

## 1.36.0 (May)

| Advisory | About | Vault-X |
|---|---|---|
| GHSA-pfp2-jhgq-6hg5, GHSA-w6h6-8r66-hcv7 | CSRF on SSO sign-in | **Not vulnerable.** The own sign-in via Authentik uses a state in a signed cookie (compared in constant time), a nonce and PKCE. For the Bitwarden apps via Authentik (since #300, plugin `bitwarden-sso`) the app's state also goes into that cookie. PKCE S256 is required, every kind of app has a fixed return URL, and the code works once and for 10 minutes. The app then checks its state itself. |
| CVE-2026-47159 (GHSA-hxqh-ff5p-wfr3) | SSO discovery revealed organizations and gave a pre-validation token | **Not vulnerable.** With the plugin `bitwarden-sso`, `/api/organizations/domain/sso/verified` gives the same SSO identifier `vaultx` for every address: no organizations, and not whether the address exists. The token of `/identity/sso/prevalidate` is random and grants nothing (authorize does not use it). Prelogin gives fixed KDF settings per address for an unknown address (#276), with a limit per IP address (#269). |
| GHSA-j4j8-gpvj-7fqr, GHSA-6x5c-84vm-5j56 | SSO linked itself to an existing account | **Not vulnerable.** An Authentik account is only linked when the user does it themselves (user menu > *Authentik accounts*). An unknown Authentik account gets a choice screen, never an existing account automatically based on the e-mail address (#128, #136). The Bitwarden apps via Authentik only sign in to a linked account, never by e-mail address (test in `tests/test_bitwarden_advisories.py`). |
| GHSA-72vh-x5jq-m82g | SSRF via icons | **Not vulnerable**, see [Icons](#icons-ssrf). |

## 1.37.0 (July)

| Advisory | About | Vault-X |
|---|---|---|
| GHSA-hw4g-2v3f-74x5, GHSA-vh5m-fc9v-m84g | SSRF via icons | **Not vulnerable**, see [Icons](#icons-ssrf). |
| GHSA-xwf8-pjh7-h589 | Items of another organization | **Not vulnerable.** Permissions are recomputed on every request. An item of an organization you are not a member of or have no key for returns 404. |
| GHSA-88qc-6ch9-mc3j | Policies bypassed during a directory import | **Not applicable:** no policies and no Directory Connector. |
| GHSA-rxhg-2pw9-vf25 | Bypassing a Send's maximum access count by opening concurrently | **Not vulnerable.** The Send is locked when opened (`SELECT … FOR UPDATE`). Counter and limit are checked and increased in the same transaction. |
| GHSA-96f7-78q5-j345 | Flooding the hub without sign-in | **Not vulnerable.** There is no anonymous hub. `/notifications/hub` only accepts a connection after a valid access token, waits at most 10 seconds for the handshake and keeps at most 20 connections per user. |
| GHSA-455c-vgg9-jxw8 | Sharing an item to another organization | **Not vulnerable.** Sharing is only possible to collections of the target organization where you may edit (`_check_target`). |
| GHSA-f3qw-qg77-hmm4, GHSA-jq2g-h4xr-4mcr | Import into an organization without the rights for it | **Not applicable:** `/ciphers/import` only accepts personal items. An item with `organizationId` is refused. |
| GHSA-rqf8-2568-r7mc | A manager saw data of the whole organization | **Not applicable:** no manager role. A member only gets the collections they have access to. |

## 1.37.3 (September): no advisory, but two improvements

| Vaultwarden | Vault-X |
|---|---|
| Prelogin and *auth requests* get a request limit | **Adopted in #269:** prelogin at most 60 requests per minute per IP address, with `429` and `Retry-After`. *Auth requests* do not exist in Vault-X. |
| *Remember 2FA* expires when the password or the second step changes | **Adopted in #268:** remembered devices expire on every change of the second step and when a recovery code is used. With a new password that already happened. |

## 1.37.4 (October): details mostly not public yet

One bug has been described in the meantime: **CVE-2026-95814** (VulnCheck, CVSS 8.6). In Vaultwarden
up to and including 1.37.3 the queries for collection access (`get_user_collections_access_flags`,
`get_group_collections_access_flags`, `is_in_full_access_group`) ignored the member's status. A
member who was not yet confirmed or already revoked could thus read, change and delete items of the
shared vault and use their attachments. That is presumably the advisory GHSA-69q9-v8p6-xvx3 below.

| Advisory | About | Vault-X |
|---|---|---|
| GHSA-69q9-v8p6-xvx3 (high) | Revoked members of an organization (CVE-2026-95814) | **Checked and pinned with a test** (`tests/test_vault_org_pending_members.py`, backlog 166). In Vault-X only a stored, hence confirmed, organization key gives access (`access_for` in `app/services/vault_orgs.py`). A member without a key sees nothing in the sync, and every request on an item of the shared vault returns 403 or 404: read, change, delete, restore, collections, attachments, new item, share and export. That also applies when their team has access to a collection, and to an admin who is not confirmed yet. Access is computed on every request from the membership, the confirmed key and the access to collections. Whoever leaves the organization or team loses access at the next request. A deactivated user can no longer get in with the apps. **Design choice:** if someone only drops out of their Authentik group, the stored organization key stays; if they come back into the group, they have access again right away, without a new confirmation (otherwise everyone would have to be confirmed again after every sign-in hiccup). If an admin removes someone from the organization in Vault-X, since #277 their key and personal collection access go too, and they must be confirmed again after a return, as with Bitwarden. Replacing an organization key is not possible, at Bitwarden neither: whoever ever had it may have kept it. |
| GHSA-7jg8-8m5x-6j9r | Two-step verification | **Checked**, as far as possible without details. The 2FA improvements of 1.37.3 are in Vault-X (#268). Wrong codes count towards the lockout. |
| GHSA-v576-3wvq-xh3c | Organization invitations | **Not applicable:** no invitations by e-mail or token. Members are Vault-X users that an admin adds or that come in via Authentik groups. An admin with a key confirms them. |
| GHSA-q5x6-grh5-fqgc | Attachments | **Checked.** Creating, uploading or deleting an attachment requires edit rights on the item, and the attachment must belong to that item. Downloading goes via a link with an HMAC signature on attachment id and expiry time. The content is end-to-end encrypted. |
| GHSA-64mc-4p6f-r7x9 | Organization events | **Not applicable:** no Bitwarden event log API. Vault-X's audit log only shows a regular user the organizations they manage. |
| GHSA-7ccc-c43j-4p36 | Sharing items | **Checked.** First all checks, then one transaction: an error halfway leaves nothing half shared. Attachments only go along if the app re-encrypted every attachment's key; otherwise Vault-X refuses the whole share. |
| GHSA-qwx4-wcv4-mpcv | Organization API key | **Not applicable:** no API key per organization. The keys for the [dashboard API](dashboard-api.md) are personal and can only read. |

## 1.37.5 (November): details not public yet

| Advisory | About | Vault-X |
|---|---|---|
| GHSA-x9cq-f669-vrr4 | Website icons | **Checked**, see [Icons](#icons-ssrf). |
| GHSA-9pjj-f9g5-3x4c | Emergency access | **Checked.** Every step checks who the owner is and who the trusted person is. Viewing and takeover are only possible after approval or after the waiting time, takeover only if the owner chose that. The trusted person only sees the owner's personal items, no organization items. |

## Icons (SSRF)

The Bitwarden apps request the icon of every website (`/icons/<domain>/icon.png`). Vault-X fetches it
itself (`app/services/icons.py`). This is how nobody can abuse that to get into the internal network:

- only domain names, no IP addresses or ports;
- on every connection, also after a redirect, Vault-X resolves the name itself and checks every
  address right before connecting. It then connects to exactly that address, so DNS rebinding does
  not help;
- at most 3 redirects, 5 seconds, 512 KiB for a page and 256 KiB for an icon;
- only real images back, no SVG.

There is one **deliberate** exception. For domains Vault-X itself knows from NPM or the catalog (your
own apps) it may use an internal address, and there it does not verify the certificate. Even then
only an image comes back, never anything else.

## Checking again

As soon as Vaultwarden releases the details of 1.37.4 and 1.37.5, or a new release has advisories,
this document comes back into the backlog.
