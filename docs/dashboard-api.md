# Read API for your dashboard

With `GET /api/v1/stats` another program, for example your own dashboard, reads statistics from
Vault-X: how many vault items, on how many devices you are logged in, active sessions, apps from NPM,
links and logins of the last 24 hours.

What the API does **not** give: passwords, names or URLs of vault items, the content of notes or
links. The vault and notes are end-to-end encrypted; Vault-X itself only knows their type and count,
and this API gives no more. With an API key you can also change nothing and ask for nothing other than
`/api/v1/stats`.

## 1. Create a key

1. Open your own account in Vault-X (click your name at the top right).
2. At **API keys for your dashboard**: **Create key**, give it a name (e.g. "Dashboard") and choose how
   long it is valid: 7, 30 or 90 days (default) or a year. A key that never expires is no longer
   possible; through the API `expires_in_days` is 1 to 365 (default 90).
3. Copy the key (`vxk_...`). You see it only once; Vault-X only keeps a hash.

The list shows for each key when and from which IP it was last used. **Revoke** makes it invalid at
once. Creating and revoking are in the audit log.

Vault-X marks a key with **no expiry date** (from before this rule), **expired**, **never used** (a
week after creating it) or **not used for … days** (after 90 days). Such a key keeps working until it
expires or you revoke it; you do that yourself. `python -m app.cli doctor` shows the same remarks as
*LET OP*.

If you are an instance administrator, you get the figures of all of Vault-X (`"scope": "instance"`,
with a block `users`). A regular user only gets their own figures (`"scope": "user"`).

## 2. Reading it

```bash
curl -s -H "Authorization: Bearer vxk_..." https://vaultx.example.com/api/v1/stats
```

From a backend (Node, Python, ...) that always works. If you want to call Vault-X directly from your
dashboard's browser (fetch in the frontend), put your dashboard's address in `/etc/vaultx/vaultx.env`
and restart Vault-X:

```bash
VAULTX_DASHBOARD_ORIGINS=https://dashboard.example.com
```

```js
const res = await fetch("https://vaultx.example.com/api/v1/stats", {
  headers: { Authorization: `Bearer ${import.meta.env.VITE_VAULTX_API_KEY}` },
});
const stats = await res.json();
console.log(stats.vault.items.total, stats.vault.devices.total);
```

Watch out: anyone who opens your dashboard can read a key in the frontend. Rather fetch the figures in
your dashboard's backend, or create a key on an account without administrator rights if your dashboard
is publicly reachable. Cookies are never sent along (CORS without credentials), so another website
cannot read with your Vault-X session.

The local nginx allows 60 requests per minute per IP (with some slack); above that comes `429`.
Refreshing once every 30 to 60 seconds is plenty.

## 3. Response

```json
{
  "scope": "instance",
  "version": "0.7.0",
  "generated_at": "2026-11-16T21:50:00Z",
  "users": {
    "total": 3, "active": 3, "admins": 1, "with_authentik": 2, "with_password": 2,
    "logged_in_last_24h": 1, "locked": 0
  },
  "sessions": { "active": 2, "users": 1 },
  "vault": {
    "accounts": 1,
    "with_two_factor": 1,
    "last_change_at": "2026-11-16T20:12:03Z",
    "items": {
      "total": 412, "logins": 380, "notes": 20, "cards": 4, "identities": 3, "ssh_keys": 5,
      "other": 0, "favorites": 12, "archived": 0, "in_trash": 7
    },
    "folders": 14,
    "attachments": { "count": 6, "bytes": 1048576 },
    "devices": {
      "total": 3,
      "active_last_30_days": 2,
      "by_type": { "Edge-extensie": 1, "Android": 1, "Edge": 1 },
      "last_seen_at": "2026-11-16T21:40:00Z"
    }
  },
  "invuller": {
    "devices_with_authentik_unlock": 2, "users_with_authentik_unlock": 1,
    "fills_last_24h": 17, "failed_logins_last_24h": 0
  },
  "notes": { "total": 25, "in_trash": 1, "last_change_at": "2026-11-15T09:00:00Z" },
  "links": { "total": 950, "pinned": 10, "last_added_at": "2026-11-16T18:00:00Z", "collections": 22, "tags": 60 },
  "catalog": {
    "applications": 18,
    "by_status": { "protected": 12, "restricted": 3, "unprotected": 2, "offline": 1 },
    "auto_login": 5,
    "hosts": 21,
    "hosts_online": 20,
    "hosts_with_ssl": 21,
    "npm_connections": [
      { "name": "NPM", "enabled": true, "npm_version": "2.16.0",
        "last_sync_at": "2026-11-16T21:45:00Z", "last_sync_status": "ok" }
    ]
  },
  "activity_last_24h": {
    "events": 140, "logins": 3, "failed_logins": 0, "vault_logins": 4, "failed_vault_logins": 1
  }
}
```

| Field | Meaning |
| --- | --- |
| `sessions` | Active sessions in Vault-X's web interface and how many different users |
| `vault.devices` | Bitwarden apps, extensions and the web vault that are logged in (not revoked); "active" = seen in the last 30 days |
| `vault.items` | Vault items per kind, without the trash; `in_trash` separately |
| `catalog.by_status` | As in the catalog: `protected` (Authentik), `restricted`, `unprotected`, `offline`, `removed`, `unknown` |
| `invuller` | Vault-X Invuller: browsers that open the vault with Authentik (not revoked), and fills and failed logins after filling in the last 24 hours |
| `activity_last_24h` | From the audit log: logins on Vault-X and on the vault, succeeded and failed |

Times are in UTC (ISO 8601). `/api/v1/stats` also works when logged in to the web interface (without a
key), handy to look at the response. The full description is in the OpenAPI documentation at
`/api/docs` (administrators, with `VAULTX_API_DOCS=true`) under "stats".
