// App secrets: loading, opening and writing back. Everything the server gets is sealed here first:
// the environment key with the key of your vault, names and values with the environment key, and a
// value key once more for every machine that may read it. The token of a machine is made here and
// shown once; the server only gets a login key derived from it.

import { api } from "../api/client";
import { type UserKey, decryptToBytes, encryptFromBytes } from "../vault/crypto";
import {
  type Bytes,
  type EnvKeys,
  MAX_VALUE_BYTES,
  SecretsCryptoError,
  envKeys,
  formatToken,
  machineKeys,
  nameHash,
  openName,
  openValue,
  openValueKey,
  openWrapKey,
  randomBytes,
  sealName,
  sealValue,
  sealValueKey,
  sealWrapKey,
  wrapForMachine,
} from "./crypto";
import {
  type AppSummary,
  type EnvDetailWire,
  type EnvSummary,
  type Machine,
  type OpenEnv,
  type OpenSecret,
  type OpenVersion,
  type Overview,
  type ReadRow,
  type SecretWire,
  type VersionWire,
  batches,
  byName,
  readable,
} from "./model";

export const BASE = "/api/v1/me/app-secrets";
/** Where the build puts the command (frontend/vite.config.ts). */
export const CLI_DIR = "/secrets";
export const CLI_FILE = "vaultx-secrets.mjs";

const uuid = () => globalThis.crypto.randomUUID();

/** A value that is too long for one secret (the server has the same limit on the sealed text). */
export class ValueTooLargeError extends Error {}

export function checkValue(value: string): void {
  if (new TextEncoder().encode(value).length > MAX_VALUE_BYTES) throw new ValueTooLargeError();
}

// ------------------------------------------------------------------------------- overview, apps

export const loadOverview = () => api.get<Overview>(BASE);

export const createApp = (name: string) => api.post<AppSummary>(`${BASE}/apps`, { name });
export const renameApp = (id: string, name: string) => api.patch<void>(`${BASE}/apps/${id}`, { name });
export const deleteApp = (id: string) => api.delete(`${BASE}/apps/${id}`);

/** A new environment gets its own random key, stored sealed with the key of your vault. */
export async function createEnvironment(appId: string, name: string, userKey: UserKey): Promise<EnvSummary> {
  const key_enc = await encryptFromBytes(randomBytes(32), userKey);
  return api.post<EnvSummary>(`${BASE}/apps/${appId}/environments`, { name, key_enc });
}

export const renameEnvironment = (id: string, name: string) => api.patch<void>(`${BASE}/environments/${id}`, { name });
export const deleteEnvironment = (id: string) => api.delete(`${BASE}/environments/${id}`);

// ------------------------------------------------------------------------------- opening

async function openVersion(keys: EnvKeys, secretId: string, name: string, v: VersionWire): Promise<OpenVersion> {
  const key = await openValueKey(keys, secretId, v.id, v.key_enc);
  const doc = await openValue(key, secretId, v.id, v.value_enc);
  // Name and value are sealed together: a value moved under another name does not open as that name.
  if (doc.name !== name) throw new SecretsCryptoError("damaged");
  return { id: v.id, version: v.version, created_at: v.created_at, value: doc.value, key };
}

async function openSecret(keys: EnvKeys, s: SecretWire): Promise<OpenSecret> {
  const name = await openName(keys, s.id, s.name_enc);
  return {
    id: s.id,
    name,
    created_at: s.created_at,
    updated_at: s.updated_at,
    current: await openVersion(keys, s.id, name, s.current),
    previous: s.previous ? await openVersion(keys, s.id, name, s.previous) : null,
  };
}

export async function openEnvironment(detail: EnvDetailWire, userKey: UserKey): Promise<OpenEnv> {
  const keys = await envKeys(await decryptToBytes(detail.key_enc, userKey));
  const secrets: OpenSecret[] = [];
  const broken: string[] = [];
  for (const s of detail.secret_list) {
    try {
      secrets.push(await openSecret(keys, s));
    } catch (err) {
      if (!(err instanceof SecretsCryptoError)) throw err;
      broken.push(s.id);
    }
  }
  return {
    id: detail.id,
    app_id: detail.app_id,
    app_name: detail.app_name,
    name: detail.name,
    keys,
    secrets: secrets.sort(byName),
    broken,
    machines: detail.machine_list,
  };
}

export async function loadEnvironment(envId: string, userKey: UserKey): Promise<OpenEnv> {
  return openEnvironment(await api.get<EnvDetailWire>(`${BASE}/environments/${envId}`), userKey);
}

// ------------------------------------------------------------------------------- secrets

interface MachineKeyBody {
  machine_id: string;
  key_wrapped: string;
}

interface VersionBody {
  id: string;
  key_enc: string;
  value_enc: string;
  machine_keys: MachineKeyBody[];
}

const wrapKeys = new WeakMap<OpenEnv, Map<string, Promise<Bytes>>>();

/** The unwrap key of a machine, opened with the environment key (once per loaded environment). */
function wrapKey(env: OpenEnv, machine: Machine): Promise<Bytes> {
  let cache = wrapKeys.get(env);
  if (!cache) wrapKeys.set(env, (cache = new Map()));
  let key = cache.get(machine.id);
  if (!key) cache.set(machine.id, (key = openWrapKey(env.keys, machine.id, machine.wrap_key_enc)));
  return key;
}

/** A new version of a value, with its key sealed once for every machine that may read the secret. */
async function newVersion(env: OpenEnv, secretId: string, name: string, value: string, isNew: boolean): Promise<VersionBody> {
  checkValue(value);
  const id = uuid();
  const valueKey = randomBytes(32);
  const machine_keys: MachineKeyBody[] = [];
  for (const m of env.machines) {
    if (m.status === "revoked") continue;
    // A new secret is only for the machines that read everything; the others get it when you choose so.
    if (!m.all_secrets && (isNew || !m.secret_ids.includes(secretId))) continue;
    machine_keys.push({ machine_id: m.id, key_wrapped: await wrapForMachine(await wrapKey(env, m), m.id, secretId, id, valueKey) });
  }
  return {
    id,
    key_enc: await sealValueKey(env.keys, secretId, id, valueKey),
    value_enc: await sealValue(valueKey, secretId, id, { name, value }),
    machine_keys,
  };
}

/** Add secrets (one, or a whole imported .env): in as few requests as the size allows. Returns how many. */
export async function addSecrets(env: OpenEnv, entries: readonly { name: string; value: string }[], imported = false): Promise<number> {
  const bodies = [];
  for (const e of entries) {
    const id = uuid();
    bodies.push({
      id,
      name_enc: await sealName(env.keys, id, e.name),
      name_hash: await nameHash(env.keys, e.name),
      version: await newVersion(env, id, e.name, e.value, true),
    });
  }
  let created = 0;
  for (const part of batches(bodies, (b) => b.version.value_enc.length + 600 + b.version.machine_keys.length * 160)) {
    const r = await api.post<{ created: number }>(`${BASE}/environments/${env.id}/secrets`, { secrets: part, imported });
    created += r.created;
  }
  return created;
}

/** A new value next to the old one: both stay valid until you remove the old one. */
export async function replaceSecret(env: OpenEnv, secret: OpenSecret, value: string): Promise<void> {
  await api.post(`${BASE}/secrets/${secret.id}/versions`, await newVersion(env, secret.id, secret.name, value, false));
}

/** The old value goes: from now on every machine only gets the new one. */
export const finishReplace = (secretId: string) => api.post(`${BASE}/secrets/${secretId}/finish`);

/** The name is sealed together with every value, so the values are sealed again (same keys, so the machines keep reading). */
export async function renameSecret(env: OpenEnv, secret: OpenSecret, name: string): Promise<void> {
  const versions = [secret.current, ...(secret.previous ? [secret.previous] : [])];
  await api.patch(`${BASE}/secrets/${secret.id}`, {
    name_enc: await sealName(env.keys, secret.id, name),
    name_hash: await nameHash(env.keys, name),
    values: await Promise.all(
      versions.map(async (v) => ({
        version_id: v.id,
        value_enc: await sealValue(v.key, secret.id, v.id, { name, value: v.value }),
      })),
    ),
  });
}

export const deleteSecret = (secretId: string) => api.delete(`${BASE}/secrets/${secretId}`);

// ------------------------------------------------------------------------------- machines

export interface MachineChoice {
  name: string;
  allSecrets: boolean;
  secretIds: string[];
  days: number;
  networks: string[];
}

interface VersionKeyBody {
  version_id: string;
  key_wrapped: string;
}

function versionsOf(secrets: readonly OpenSecret[]): { secret: OpenSecret; version: OpenVersion }[] {
  return secrets.flatMap((secret) => [secret.current, ...(secret.previous ? [secret.previous] : [])].map((version) => ({ secret, version })));
}

const chosen = (env: OpenEnv, allSecrets: boolean, secretIds: readonly string[]) =>
  allSecrets ? env.secrets : env.secrets.filter((s) => secretIds.includes(s.id));

/**
 * A new machine. Returns its token: the only copy, shown once. The server gets a login key derived
 * from it and the value keys sealed for this machine, and can open neither.
 */
export async function createMachine(env: OpenEnv, choice: MachineChoice): Promise<{ machine: Machine; token: string }> {
  const id = uuid();
  const secret = randomBytes(32);
  const keys = await machineKeys(id, secret);
  const sealed: VersionKeyBody[] = [];
  for (const { secret: s, version } of versionsOf(chosen(env, choice.allSecrets, choice.secretIds))) {
    sealed.push({ version_id: version.id, key_wrapped: await wrapForMachine(keys.wrap, id, s.id, version.id, version.key) });
  }
  const machine = await api.post<Machine>(`${BASE}/environments/${env.id}/machines`, {
    id,
    name: choice.name,
    auth_key: keys.auth,
    wrap_key_enc: await sealWrapKey(env.keys, id, keys.wrap),
    all_secrets: choice.allSecrets,
    secret_ids: choice.allSecrets ? [] : choice.secretIds,
    expires_in_days: choice.days,
    allowed_networks: choice.networks,
    keys: sealed,
  });
  return { machine, token: formatToken(id, secret) };
}

export interface MachineChange {
  name?: string;
  /** Renew: valid this many days from now. */
  days?: number;
  networks?: string[];
  /** Another choice of secrets. */
  access?: { allSecrets: boolean; secretIds: string[] };
}

/** Rename, renew, other networks or another choice of secrets; the token stays the same. */
export async function updateMachine(env: OpenEnv, machine: Machine, change: MachineChange): Promise<void> {
  const body: Record<string, unknown> = {};
  if (change.name !== undefined) body.name = change.name;
  if (change.days !== undefined) body.expires_in_days = change.days;
  if (change.networks !== undefined) body.allowed_networks = change.networks;
  if (change.access) {
    const have = new Set(versionsOf(readable(machine, env.secrets)).map((v) => v.version.id));
    const wrap = await wrapKey(env, machine);
    const keys: VersionKeyBody[] = [];
    for (const { secret, version } of versionsOf(chosen(env, change.access.allSecrets, change.access.secretIds))) {
      if (have.has(version.id)) continue;
      keys.push({ version_id: version.id, key_wrapped: await wrapForMachine(wrap, machine.id, secret.id, version.id, version.key) });
    }
    body.all_secrets = change.access.allSecrets;
    body.secret_ids = change.access.allSecrets ? [] : change.access.secretIds;
    body.keys = keys;
  }
  await api.patch(`${BASE}/machines/${machine.id}`, body);
}

export const revokeMachine = (id: string) => api.post(`${BASE}/machines/${id}/revoke`);
export const deleteMachine = (id: string) => api.delete(`${BASE}/machines/${id}`);
export const confirmIp = (id: string) => api.post(`${BASE}/machines/${id}/confirm-ip`);

export const loadReads = (envId: string, machineId?: string) =>
  api.get<ReadRow[]>(`${BASE}/environments/${envId}/reads`, { machine_id: machineId, limit: 200 });
