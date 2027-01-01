// The browser side against a stand-in server that keeps the same rule as the real one: a new value
// comes with its key for exactly the machines that may read it. What a machine then gets is opened
// the way vaultx-secrets does it: with nothing but its token.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import { type UserKey, importSymmetricKey } from "../vault/crypto";
import { machineKeys, openValue, parseToken, randomBytes, unwrapForMachine } from "./crypto";
import type { EnvDetailWire, Machine, SecretWire, VersionWire } from "./model";
import {
  ValueTooLargeError,
  addSecrets,
  createEnvironment,
  createMachine,
  finishReplace,
  loadEnvironment,
  renameSecret,
  replaceSecret,
  revokeMachine,
  updateMachine,
} from "./store";

interface StoredVersion extends VersionWire {
  state: "current" | "previous";
}

interface Stored {
  id: string;
  name_enc: string;
  name_hash: string;
  versions: StoredVersion[];
}

class FakeServer {
  key_enc = "";
  secrets: Stored[] = [];
  machines: (Machine & { auth_key: string })[] = [];
  /** machine id -> version id -> sealed value key */
  keys = new Map<string, Map<string, string>>();
  posts: { path: string; body: any }[] = [];

  private readers(secretId: string | null): string[] {
    return this.machines.filter((m) => m.status !== "revoked" && (m.all_secrets || (secretId !== null && m.secret_ids.includes(secretId)))).map((m) => m.id);
  }

  private addVersion(secretId: string, isNew: boolean, v: any, version: number): StoredVersion {
    const given = (v.machine_keys as { machine_id: string; key_wrapped: string }[]).map((k) => k.machine_id).sort();
    const wanted = this.readers(isNew ? null : secretId).sort();
    if (JSON.stringify(given) !== JSON.stringify(wanted)) throw new ApiError(409, "app_secrets_changed", "changed");
    for (const k of v.machine_keys) this.keys.get(k.machine_id)?.set(v.id, k.key_wrapped);
    return { id: v.id, version, key_enc: v.key_enc, value_enc: v.value_enc, created_at: "2027-01-01T00:00:00Z", state: "current" };
  }

  private live(allSecrets: boolean, ids: string[]): string[] {
    return this.secrets.filter((s) => allSecrets || ids.includes(s.id)).flatMap((s) => s.versions.map((v) => v.id));
  }

  detail(): EnvDetailWire {
    const wire = (s: Stored): SecretWire => ({
      id: s.id,
      name_enc: s.name_enc,
      created_at: "2027-01-01T00:00:00Z",
      updated_at: "2027-01-01T00:00:00Z",
      current: s.versions.find((v) => v.state === "current") as VersionWire,
      previous: s.versions.find((v) => v.state === "previous") ?? null,
    });
    return {
      id: "env",
      app_id: "app",
      app_name: "shop",
      name: "production",
      key_enc: this.key_enc,
      revision: 1,
      created_at: "2027-01-01T00:00:00Z",
      secrets: this.secrets.length,
      machines: this.machines.length,
      new_ips: 0,
      replacing: 0,
      secret_list: this.secrets.map(wire),
      machine_list: this.machines.map(({ auth_key: _a, ...m }) => m),
    };
  }

  post(path: string, body: any): unknown {
    this.posts.push({ path, body });
    let m: RegExpExecArray | null;
    if (path.endsWith("/apps/app/environments")) {
      this.key_enc = body.key_enc;
      return this.detail();
    }
    if (path.endsWith("/environments/env/secrets")) {
      for (const s of body.secrets) {
        this.secrets.push({ id: s.id, name_enc: s.name_enc, name_hash: s.name_hash, versions: [this.addVersion(s.id, true, s.version, 1)] });
      }
      return { created: body.secrets.length };
    }
    if ((m = /\/secrets\/([^/]+)\/versions$/.exec(path))) {
      const s = this.secrets.find((x) => x.id === m![1])!;
      const current = s.versions.find((v) => v.state === "current")!;
      const next = this.addVersion(s.id, false, body, current.version + 1);
      current.state = "previous";
      s.versions = [next, current];
      return {};
    }
    if ((m = /\/secrets\/([^/]+)\/finish$/.exec(path))) {
      const s = this.secrets.find((x) => x.id === m![1])!;
      s.versions = s.versions.filter((v) => v.state === "current");
      return {};
    }
    if (path.endsWith("/environments/env/machines")) {
      const needed = this.live(body.all_secrets, body.secret_ids).sort();
      const given = (body.keys as { version_id: string }[]).map((k) => k.version_id).sort();
      if (JSON.stringify(given) !== JSON.stringify(needed)) throw new ApiError(409, "app_secrets_changed", "changed");
      this.keys.set(body.id, new Map(body.keys.map((k: any) => [k.version_id, k.key_wrapped])));
      const machine: Machine & { auth_key: string } = {
        id: body.id,
        name: body.name,
        status: "active",
        all_secrets: body.all_secrets,
        secret_ids: body.secret_ids,
        wrap_key_enc: body.wrap_key_enc,
        expires_at: "2028-01-01T00:00:00Z",
        allowed_networks: body.allowed_networks,
        created_at: "2027-01-01T00:00:00Z",
        revoked_at: null,
        last_read_at: null,
        last_ip: null,
        last_versions: {},
        known_ips: [],
        new_ip: null,
        new_ip_at: null,
        auth_key: body.auth_key,
      };
      this.machines.push(machine);
      return machine;
    }
    if ((m = /\/machines\/([^/]+)\/revoke$/.exec(path))) {
      this.machines.find((x) => x.id === m![1])!.status = "revoked";
      this.keys.delete(m[1]);
      return {};
    }
    throw new Error(`unexpected POST ${path}`);
  }

  patch(path: string, body: any): unknown {
    let m: RegExpExecArray | null;
    if ((m = /\/secrets\/([^/]+)$/.exec(path))) {
      const s = this.secrets.find((x) => x.id === m![1])!;
      s.name_enc = body.name_enc;
      s.name_hash = body.name_hash;
      for (const v of body.values) s.versions.find((x) => x.id === v.version_id)!.value_enc = v.value_enc;
      return {};
    }
    if ((m = /\/machines\/([^/]+)$/.exec(path))) {
      const machine = this.machines.find((x) => x.id === m![1])!;
      if (body.name) machine.name = body.name;
      if (body.all_secrets !== undefined) {
        const have = this.keys.get(machine.id)!;
        const needed = new Set(this.live(body.all_secrets, body.secret_ids));
        const given = (body.keys as { version_id: string; key_wrapped: string }[]).map((k) => k.version_id).sort();
        const missing = [...needed].filter((id) => !have.has(id)).sort();
        if (JSON.stringify(given) !== JSON.stringify(missing)) throw new ApiError(409, "app_secrets_changed", "changed");
        for (const id of [...have.keys()]) if (!needed.has(id)) have.delete(id);
        for (const k of body.keys) have.set(k.version_id, k.key_wrapped);
        machine.all_secrets = body.all_secrets;
        machine.secret_ids = body.secret_ids;
      }
      return {};
    }
    throw new Error(`unexpected PATCH ${path}`);
  }

  /** What GET /api/v1/app-secrets/pull answers to this login key. */
  pull(machineId: string, auth: string) {
    const machine = this.machines.find((m) => m.id === machineId);
    if (!machine || machine.auth_key !== auth || machine.status === "revoked") return null;
    const keys = this.keys.get(machineId)!;
    return this.secrets
      .filter((s) => machine.all_secrets || machine.secret_ids.includes(s.id))
      .map((s) => ({
        id: s.id,
        versions: s.versions.filter((v) => keys.has(v.id)).map((v) => ({ id: v.id, state: v.state, key_wrapped: keys.get(v.id)!, value_enc: v.value_enc })),
      }));
  }
}

const server = vi.hoisted(() => ({ current: null as unknown as FakeServer }));

vi.mock("../api/client", async (original) => {
  const real = await original<typeof import("../api/client")>();
  return {
    ...real,
    api: {
      get: async () => server.current.detail(),
      post: async (path: string, body?: unknown) => server.current.post(path, body ?? {}),
      patch: async (path: string, body: unknown) => server.current.patch(path, body),
      put: async () => ({}),
      delete: async () => undefined,
    },
  };
});

/** The machine side: the token, and nothing else, opens what the server hands out. */
async function machineReads(token: string, state: "current" | "previous" = "current"): Promise<Record<string, string> | null> {
  const { id, secret } = parseToken(token);
  const keys = await machineKeys(id, secret);
  const pulled = server.current.pull(id, keys.auth);
  if (!pulled) return null;
  const out: Record<string, string> = {};
  for (const s of pulled) {
    const v = s.versions.find((x) => x.state === state);
    if (!v) continue;
    const valueKey = await unwrapForMachine(keys.wrap, id, s.id, v.id, v.key_wrapped);
    const doc = await openValue(valueKey, s.id, v.id, v.value_enc);
    out[doc.name] = doc.value;
  }
  return out;
}

let userKey: UserKey;
const open = () => loadEnvironment("env", userKey);

beforeEach(async () => {
  server.current = new FakeServer();
  userKey = await importSymmetricKey(randomBytes(64));
  await createEnvironment("app", "production", userKey);
});

describe("app secrets in the browser", () => {
  it("sends nothing readable and opens it again with the key of the vault", async () => {
    await addSecrets(await open(), [
      { name: "DATABASE_URL", value: "postgres://shop:hunter2@db.example.com/shop" },
      { name: "API_KEY", value: "sk-test-123" },
    ]);
    const sent = JSON.stringify(server.current.posts);
    for (const plain of ["DATABASE_URL", "API_KEY", "hunter2", "sk-test-123"]) expect(sent).not.toContain(plain);

    const env = await open();
    expect(env.secrets.map((s) => [s.name, s.current.value])).toEqual([
      ["API_KEY", "sk-test-123"],
      ["DATABASE_URL", "postgres://shop:hunter2@db.example.com/shop"],
    ]);
    expect(env.broken).toEqual([]);

    // Another vault key opens nothing.
    const other = await importSymmetricKey(randomBytes(64));
    await expect(loadEnvironment("env", other)).rejects.toThrow();
  });

  it("gives a machine only what was chosen, and its token never reaches the server", async () => {
    await addSecrets(await open(), [
      { name: "DB", value: "one" },
      { name: "API", value: "two" },
    ]);
    const env = await open();
    const db = env.secrets.find((s) => s.name === "DB")!;
    const all = await createMachine(env, { name: "web-1", allSecrets: true, secretIds: [], days: 90, networks: [] });
    const some = await createMachine(env, { name: "worker", allSecrets: false, secretIds: [db.id], days: 90, networks: ["192.168.1.20"] });

    expect(all.token).toMatch(/^vxm_[A-Za-z0-9_-]{22}_[A-Za-z0-9_-]{43}$/);
    const sent = JSON.stringify(server.current.posts);
    expect(sent).not.toContain(all.token);
    expect(sent).not.toContain(all.token.slice(27));
    expect(sent).not.toContain(some.token.slice(27));

    expect(await machineReads(all.token)).toEqual({ DB: "one", API: "two" });
    expect(await machineReads(some.token)).toEqual({ DB: "one" });
    // A token of another machine opens nothing of this one.
    const { id } = parseToken(some.token);
    const forged = await machineKeys(id, randomBytes(32));
    expect(server.current.pull(id, forged.auth)).toBeNull();
  });

  it("hands a new secret to the machines that read everything, not to a chosen list", async () => {
    await addSecrets(await open(), [{ name: "DB", value: "one" }]);
    let env = await open();
    const all = await createMachine(env, { name: "web-1", allSecrets: true, secretIds: [], days: 90, networks: [] });
    const some = await createMachine(env, { name: "worker", allSecrets: false, secretIds: [env.secrets[0].id], days: 90, networks: [] });

    await addSecrets(await open(), [{ name: "NEW", value: "three" }]);
    expect(await machineReads(all.token)).toEqual({ DB: "one", NEW: "three" });
    expect(await machineReads(some.token)).toEqual({ DB: "one" });

    // Choosing it later gives the key along; taking one away removes it.
    env = await open();
    const worker = env.machines.find((m) => m.name === "worker")!;
    const fresh = env.secrets.find((s) => s.name === "NEW")!;
    await updateMachine(env, worker, { access: { allSecrets: false, secretIds: [fresh.id] } });
    expect(await machineReads(some.token)).toEqual({ NEW: "three" });
    env = await open();
    await updateMachine(env, env.machines.find((m) => m.name === "worker")!, { access: { allSecrets: true, secretIds: [] } });
    expect(await machineReads(some.token)).toEqual({ DB: "one", NEW: "three" });
  });

  it("keeps the old value next to the new one until the old one is removed", async () => {
    await addSecrets(await open(), [{ name: "DB", value: "old" }]);
    const machine = await createMachine(await open(), { name: "web-1", allSecrets: true, secretIds: [], days: 90, networks: [] });

    let env = await open();
    await replaceSecret(env, env.secrets[0], "new");
    env = await open();
    expect(env.secrets[0].current).toMatchObject({ value: "new", version: 2 });
    expect(env.secrets[0].previous).toMatchObject({ value: "old", version: 1 });
    expect(await machineReads(machine.token)).toEqual({ DB: "new" });
    expect(await machineReads(machine.token, "previous")).toEqual({ DB: "old" });

    // A machine made while both exist reads both too.
    const late = await createMachine(env, { name: "web-2", allSecrets: true, secretIds: [], days: 90, networks: [] });
    expect(await machineReads(late.token, "previous")).toEqual({ DB: "old" });

    await finishReplace(env.secrets[0].id);
    expect((await open()).secrets[0].previous).toBeNull();
    expect(await machineReads(machine.token, "previous")).toEqual({});
    expect(await machineReads(machine.token)).toEqual({ DB: "new" });
  });

  it("renames without new keys: the machines keep reading, under the new name", async () => {
    await addSecrets(await open(), [{ name: "DB", value: "old" }]);
    const machine = await createMachine(await open(), { name: "web-1", allSecrets: true, secretIds: [], days: 90, networks: [] });
    let env = await open();
    await replaceSecret(env, env.secrets[0], "new");
    env = await open();
    await renameSecret(env, env.secrets[0], "DATABASE_URL");
    expect((await open()).secrets[0]).toMatchObject({ name: "DATABASE_URL", current: { value: "new" }, previous: { value: "old" } });
    expect(await machineReads(machine.token)).toEqual({ DATABASE_URL: "new" });
    expect(await machineReads(machine.token, "previous")).toEqual({ DATABASE_URL: "old" });
  });

  it("leaves a revoked machine out of new values", async () => {
    await addSecrets(await open(), [{ name: "DB", value: "one" }]);
    const gone = await createMachine(await open(), { name: "old-host", allSecrets: true, secretIds: [], days: 90, networks: [] });
    const stays = await createMachine(await open(), { name: "web-1", allSecrets: true, secretIds: [], days: 90, networks: [] });
    await revokeMachine(parseToken(gone.token).id);
    const env = await open();
    await replaceSecret(env, env.secrets[0], "two");
    expect(await machineReads(gone.token)).toBeNull();
    expect(await machineReads(stays.token)).toEqual({ DB: "two" });
  });

  it("shows a secret that was swapped on the server as damaged instead of under the wrong name", async () => {
    await addSecrets(await open(), [
      { name: "DB", value: "one" },
      { name: "API", value: "two" },
    ]);
    const [a, b] = server.current.secrets;
    [a.name_enc, b.name_enc] = [b.name_enc, a.name_enc];
    const env = await open();
    expect(env.secrets).toEqual([]);
    expect(env.broken).toHaveLength(2);
  });

  it("refuses a value that is too long before anything is sent", async () => {
    const env = await open();
    const before = server.current.posts.length;
    await expect(addSecrets(env, [{ name: "BIG", value: "x".repeat(64 * 1024 + 1) }])).rejects.toBeInstanceOf(ValueTooLargeError);
    expect(server.current.posts).toHaveLength(before);
  });
});
