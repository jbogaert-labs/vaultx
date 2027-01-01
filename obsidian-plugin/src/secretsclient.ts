/// <reference types="node" />
// vaultx-secrets (plugin app-geheimen): fetch the secrets of this machine, keep the encrypted answer
// as a copy on the node, and open it with the token. See docs/app-geheimen.md.
//
// Two kinds of "no": Vault-X itself refuses the token (revoked, expired, wrong address, unknown): that
// is final and the copy is not used. Anything else (no answer, an error page, the plugin switched off)
// is an outage of Vault-X: then the last copy is used, so an app never fails to start because of it.

import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  type MachineKeys,
  NAME,
  SecretsCryptoError,
  loginKey,
  machineKeys,
  openValue,
  parseToken,
  unwrapForMachine,
} from "../../frontend/src/appsecrets/crypto";
import { pt } from "./texts";

export const PULL_PATH = "/api/v1/app-secrets/pull";

/** Exit codes of the command (also in --help and the docs). */
export const EXIT = { ok: 0, error: 1, usage: 2, refused: 3, unreachable: 4, missing: 5 } as const;

export class SecretsError extends Error {
  constructor(
    message: string,
    readonly exit: number = EXIT.error,
  ) {
    super(message);
  }
}

/** What Vault-X answers when it refuses this machine itself (backend/app/services/app_secrets.py). */
export const REFUSALS = ["machine_token_invalid", "machine_token_revoked", "machine_token_expired", "machine_ip_not_allowed"] as const;
export type Refusal = (typeof REFUSALS)[number];

export interface PullVersion {
  id: string;
  version: number;
  key_wrapped: string;
  value_enc: string;
}

export interface PullSecret {
  id: string;
  current: PullVersion;
  previous: PullVersion | null;
}

export interface PullAnswer {
  machine: { id: string; name: string; expires_at: string };
  app: string;
  environment: string;
  revision: number;
  server_time: string;
  secrets: PullSecret[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function version(v: unknown): PullVersion | null {
  if (!isObject(v)) return null;
  if (typeof v.id !== "string" || !UUID.test(v.id) || typeof v.key_wrapped !== "string" || typeof v.value_enc !== "string") return null;
  return { id: v.id, version: Number(v.version) || 0, key_wrapped: v.key_wrapped, value_enc: v.value_enc };
}

/** The answer of Vault-X, or null when it is something else (a page of a proxy, another program). */
export function parseAnswer(data: unknown): PullAnswer | null {
  if (!isObject(data) || !isObject(data.machine) || !Array.isArray(data.secrets)) return null;
  const m = data.machine;
  if (typeof m.id !== "string" || !UUID.test(m.id) || typeof m.expires_at !== "string" || Number.isNaN(Date.parse(m.expires_at))) return null;
  const secrets: PullSecret[] = [];
  for (const s of data.secrets) {
    if (!isObject(s) || typeof s.id !== "string" || !UUID.test(s.id)) return null;
    const current = version(s.current);
    if (!current) return null;
    const previous = s.previous === null || s.previous === undefined ? null : version(s.previous);
    if (s.previous && !previous) return null;
    secrets.push({ id: s.id, current, previous });
  }
  return {
    machine: { id: m.id, name: String(m.name ?? ""), expires_at: m.expires_at },
    app: String(data.app ?? ""),
    environment: String(data.environment ?? ""),
    revision: Number(data.revision) || 0,
    server_time: String(data.server_time ?? ""),
    secrets,
  };
}

// ------------------------------------------------------------------------------- the token

export async function readToken(env: NodeJS.ProcessEnv, tokenFile?: string): Promise<string> {
  const file = tokenFile ?? env.VAULTX_SECRETS_TOKEN_FILE;
  if (file) {
    try {
      return (await readFile(file, "utf8")).trim();
    } catch (err) {
      throw new SecretsError(pt("secrets.tokenFileUnreadable", { file, reason: reason(err) }), EXIT.usage);
    }
  }
  const value = env.VAULTX_SECRETS_TOKEN?.trim();
  if (!value) throw new SecretsError(pt("secrets.noToken"), EXIT.usage);
  return value;
}

export async function keysOf(token: string): Promise<MachineKeys> {
  try {
    const { id, secret } = parseToken(token);
    return await machineKeys(id, secret);
  } catch {
    throw new SecretsError(pt("secrets.badToken"), EXIT.usage);
  }
}

export function cleanServer(raw: string | undefined): string {
  const value = (raw ?? "").trim().replace(/\/+$/, "");
  if (!value) throw new SecretsError(pt("secrets.noServer"), EXIT.usage);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new SecretsError(pt("secrets.badServer", { server: value }), EXIT.usage);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new SecretsError(pt("secrets.badServer", { server: value }), EXIT.usage);
  return value;
}

/** http without TLS to another machine: the login key and the (encrypted) answer travel in the open. */
export function plainHttp(server: string): boolean {
  const url = new URL(server);
  return url.protocol === "http:" && !["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
}

// ------------------------------------------------------------------------------- asking Vault-X

export type Fetched =
  | { kind: "ok"; answer: PullAnswer }
  | { kind: "refused"; code: Refusal; detail: string }
  | { kind: "unreachable"; reason: string };

export type FetchLike = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal; redirect: "manual" },
) => Promise<{ status: number; headers: { get(name: string): string | null }; text(): Promise<string> }>;

/** A short reason for a person: "fetch failed" alone says nothing, the cause behind it does. */
export function reason(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === "TimeoutError" || err.name === "AbortError") return pt("secrets.noAnswerInTime");
    const cause = (err as { cause?: unknown }).cause;
    if (cause instanceof Error && cause.message) return cause.message;
    const code = (err as NodeJS.ErrnoException).code;
    return code ? `${code}: ${err.message}` : err.message;
  }
  return String(err);
}

export async function pull(server: string, keys: MachineKeys, opts: { fetch?: FetchLike; timeoutMs: number; version: string }): Promise<Fetched> {
  const ask = opts.fetch ?? (globalThis.fetch as unknown as FetchLike);
  let status: number;
  let text: string;
  try {
    const res = await ask(`${server}${PULL_PATH}`, {
      // The login key, never the token: what is sent opens no secret.
      headers: { Authorization: `Bearer ${loginKey(keys)}`, Accept: "application/json", "User-Agent": `vaultx-secrets/${opts.version}` },
      signal: AbortSignal.timeout(opts.timeoutMs),
      // A redirect (to https, to a login page of a proxy) is not followed with the login key.
      redirect: "manual",
    });
    status = res.status;
    if (status >= 300 && status < 400) {
      return { kind: "unreachable", reason: pt("secrets.redirected", { location: res.headers.get("location") ?? "?" }) };
    }
    text = await res.text();
  } catch (err) {
    return { kind: "unreachable", reason: reason(err) };
  }
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* not JSON: a page of a proxy */
  }
  if ((status === 401 || status === 403) && isObject(data) && (REFUSALS as readonly string[]).includes(String(data.error))) {
    return { kind: "refused", code: data.error as Refusal, detail: typeof data.detail === "string" ? data.detail : "" };
  }
  if (status !== 200) return { kind: "unreachable", reason: pt("secrets.httpStatus", { status }) };
  const answer = parseAnswer(data);
  if (!answer || answer.machine.id !== keys.id) return { kind: "unreachable", reason: pt("secrets.notVaultx") };
  return { kind: "ok", answer };
}

// ------------------------------------------------------------------------------- the copy on the node

export interface Copy {
  v: 1;
  server: string;
  fetched_at: string;
  answer: PullAnswer;
}

/** Where the copy goes: what you chose, what systemd gives a service (StateDirectory=), or your own state folder. */
export function defaultCacheDir(env: NodeJS.ProcessEnv = process.env, plat: string = process.platform, uid: number | undefined = process.getuid?.()): string {
  if (env.VAULTX_SECRETS_CACHE) return resolve(env.VAULTX_SECRETS_CACHE);
  if (env.STATE_DIRECTORY) return resolve(env.STATE_DIRECTORY.split(":")[0]);
  if (plat === "win32") return join(env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "vaultx-secrets");
  if (env.XDG_STATE_HOME) return join(env.XDG_STATE_HOME, "vaultx-secrets");
  if (uid === 0) return "/var/lib/vaultx-secrets";
  return join(homedir(), ".local", "state", "vaultx-secrets");
}

export const copyPath = (dir: string, machineId: string) => join(dir, `${machineId}.json`);

/** A file only this user can read, replaced in one step: a reader never sees half a file. */
export async function writePrivate(path: string, content: string): Promise<void> {
  const tmp = `${path}.${process.pid}.tmp`;
  try {
    // wx: never through a file (or link) someone put there first.
    await writeFile(tmp, content, { mode: 0o600, flag: "wx" });
    await chmod(tmp, 0o600);
    await rename(tmp, path);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

/** The answer as Vault-X gave it: still encrypted, worth nothing without the token. */
export async function writeCopy(dir: string, server: string, answer: PullAnswer, now: Date = new Date()): Promise<void> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const copy: Copy = { v: 1, server, fetched_at: now.toISOString(), answer };
  await writePrivate(copyPath(dir, answer.machine.id), `${JSON.stringify(copy)}\n`);
}

export async function readCopy(dir: string, machineId: string): Promise<Copy | null> {
  let text: string;
  try {
    text = await readFile(copyPath(dir, machineId), "utf8");
  } catch {
    return null;
  }
  try {
    const data: unknown = JSON.parse(text);
    if (!isObject(data) || data.v !== 1 || typeof data.fetched_at !== "string" || Number.isNaN(Date.parse(data.fetched_at))) return null;
    const answer = parseAnswer(data.answer);
    if (!answer || answer.machine.id !== machineId) return null;
    return { v: 1, server: String(data.server ?? ""), fetched_at: data.fetched_at, answer };
  } catch {
    return null;
  }
}

export const deleteCopy = (dir: string, machineId: string) => rm(copyPath(dir, machineId), { force: true });

// ------------------------------------------------------------------------------- opening

export interface Entry {
  name: string;
  value: string;
}

export interface Opened {
  /** The current value of every secret, by name. */
  entries: Entry[];
  /** The old value of the secrets that are being replaced (same names). */
  previous: Entry[];
}

/** Opens every value with the key from the token. Throws SecretsCryptoError when one does not open. */
export async function openAnswer(answer: PullAnswer, keys: MachineKeys): Promise<Opened> {
  const entries = new Map<string, string>();
  const previous = new Map<string, string>();
  const open = async (secretId: string, v: PullVersion): Promise<Entry> => {
    const valueKey = await unwrapForMachine(keys.wrap, keys.id, secretId, v.id, v.key_wrapped);
    const doc = await openValue(valueKey, secretId, v.id, v.value_enc);
    // The name ends up unquoted in a .env or a shell line.
    if (!NAME.test(doc.name)) throw new SecretsCryptoError("damaged");
    return doc;
  };
  for (const s of answer.secrets) {
    const current = await open(s.id, s.current);
    // Two secrets under one name cannot come from the page; then the answer was put together elsewhere.
    if (entries.has(current.name)) throw new SecretsCryptoError("damaged");
    entries.set(current.name, current.value);
    if (s.previous) {
      const old = await open(s.id, s.previous);
      if (old.name !== current.name) throw new SecretsCryptoError("damaged");
      previous.set(old.name, old.value);
    }
  }
  const list = (m: Map<string, string>) => [...m].map(([name, value]) => ({ name, value })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { entries: list(entries), previous: list(previous) };
}

// ------------------------------------------------------------------------------- the whole way

export interface LoadOptions {
  server: string;
  keys: MachineKeys;
  version: string;
  cacheDir: string;
  /** false: no copy is written or used (--no-cache). */
  cache: boolean;
  /** Do not ask Vault-X, use the copy (--offline). */
  offline: boolean;
  timeoutMs: number;
  /** Refuse a copy older than this many hours (0 = any age). */
  maxAgeHours: number;
  fetch?: FetchLike;
  now?: () => Date;
  /** Notes for the person (stderr), never the data. */
  note: (text: string) => void;
}

export interface Loaded {
  answer: PullAnswer;
  opened: Opened;
  source: "vaultx" | "copy";
  fetchedAt: string;
  /** With a copy: why Vault-X was not used. */
  why?: string;
}

const REFUSAL_TEXT: Record<Refusal, string> = {
  machine_token_invalid: "secrets.refused.invalid",
  machine_token_revoked: "secrets.refused.revoked",
  machine_token_expired: "secrets.refused.expired",
  machine_ip_not_allowed: "secrets.refused.ip",
};

/** Hours, or days from two days on: "3 hours", "5 days". */
export function age(ms: number): string {
  const hours = Math.max(0, Math.floor(ms / 3_600_000));
  if (hours < 1) return pt("secrets.lessThanAnHour");
  return hours < 48 ? pt("secrets.hours", { count: hours }) : pt("secrets.days", { count: Math.floor(hours / 24) });
}

export async function load(o: LoadOptions): Promise<Loaded> {
  const now = o.now ?? (() => new Date());
  let why = pt("secrets.offlineAsked");
  if (!o.offline) {
    const got = await pull(o.server, o.keys, { fetch: o.fetch, timeoutMs: o.timeoutMs, version: o.version });
    if (got.kind === "refused") {
      // Revoked: the copy goes too. Whoever still has it elsewhere keeps it; that is why you replace the secrets.
      if (got.code === "machine_token_revoked" && o.cache) await deleteCopy(o.cacheDir, o.keys.id).catch(() => undefined);
      throw new SecretsError(pt(REFUSAL_TEXT[got.code]), EXIT.refused);
    }
    if (got.kind === "ok") {
      try {
        const opened = await openAnswer(got.answer, o.keys);
        if (o.cache) {
          await writeCopy(o.cacheDir, o.server, got.answer, now()).catch((err: unknown) =>
            o.note(pt("secrets.copyNotWritten", { dir: o.cacheDir, reason: reason(err) })),
          );
        }
        return { answer: got.answer, opened, source: "vaultx", fetchedAt: now().toISOString() };
      } catch (err) {
        if (!(err instanceof SecretsCryptoError)) throw err;
        why = pt("secrets.answerDamaged");
      }
    } else {
      why = got.reason;
    }
  }
  if (!o.cache) throw new SecretsError(pt("secrets.unreachableNoCache", { why }), EXIT.unreachable);
  const copy = await readCopy(o.cacheDir, o.keys.id);
  if (!copy) throw new SecretsError(pt("secrets.unreachableNoCopy", { why, dir: o.cacheDir }), EXIT.unreachable);
  const old = now().getTime() - Date.parse(copy.fetched_at);
  if (o.maxAgeHours > 0 && old > o.maxAgeHours * 3_600_000) {
    throw new SecretsError(pt("secrets.copyTooOld", { why, age: age(old), max: o.maxAgeHours }), EXIT.unreachable);
  }
  let opened: Opened;
  try {
    opened = await openAnswer(copy.answer, o.keys);
  } catch (err) {
    if (!(err instanceof SecretsCryptoError)) throw err;
    throw new SecretsError(pt("secrets.copyDamaged", { why, file: copyPath(o.cacheDir, o.keys.id) }), EXIT.unreachable);
  }
  o.note(pt("secrets.usingCopy", { why, age: age(old) }));
  return { answer: copy.answer, opened, source: "copy", fetchedAt: copy.fetched_at, why };
}
