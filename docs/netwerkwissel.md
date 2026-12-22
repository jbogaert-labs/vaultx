# Network change: NPM to a new subnet

When your apps move to another subnet (like the VLAN change of 19 October, `192.168.0.x` to
`192.168.10.x`), the proxy hosts in NPM still point to the old addresses. The network change
assistant fixes them in one go.

## How it works

1. First make a config backup (*Config backup* > **Export now**, see
   [config-export.md](config-export.md)). Then you still have the old addresses.
2. NPM > the connection > card **Network change**. Fill in the old and the new subnet (the same
   size, e.g. `192.168.0.0/24` and `192.168.1.0/24`) and click **Preview**. Nothing changes yet.
3. The preview shows, per proxy host, location, stream or redirect, the old and the new address.
   The host bits stay: `192.168.0.12` becomes `192.168.1.12`. Untick what should not change.
4. **Run**: Vault-X changes one object at a time through *Manage NPM*, with a journal, a check
   afterwards and automatic rollback. At the first change that fails, it stops. The rest then stays
   as it was.

If the apps don't run on their new address yet, turn off *Check after every change*. Otherwise
Vault-X rolls back every change, because the app does not answer (yet).

The assistant only changes forward addresses that are an IP address. It leaves host names (`kuma`,
`pve.lan`) alone; you solve those in DNS.

## What you do yourself

The preview shows under **Not automatic** what Vault-X finds but does not change itself:

- an IP in the Advanced config of a host or location: change it through *Manage NPM*;
- the Authentik outpost in the block Vault-X manages: correct the outpost URL on the NPM connection
  and protect the host again;
- the connection itself (address of the NPM API, check address, outpost URL);
- in Authentik: the `authentik_host` of an outpost and the internal host of a proxy provider.

Everything is in the connection's NPM journal, and the whole in the audit log
(`npm.network_change`).
