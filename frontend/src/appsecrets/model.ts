// App secrets: what the page works with, and the decisions that need no key and no server (who is
// behind after replacing a value, what an import would do, which secrets to replace after revoking).

import type { Bytes, EnvKeys } from "./crypto";
import { NAME } from "./crypto";
import type { EnvEntry } from "./dotenv";

// ------------------------------------------------------------------------------- from the server

export interface VersionWire {
  id: string;
  version: number;
  key_enc: string;
  value_enc: string;
  created_at: string;
}

export interface SecretWire {
  id: string;
  name_enc: string;
  created_at: string;
  updated_at: string;
  current: VersionWire;
  previous: VersionWire | null;
}

export type MachineStatus = "active" | "expired" | "revoked";

export interface KnownIp {
  place: string;
  ip: string;
  first: string;
  last: string;
}

export interface Machine {
  id: string;
  name: string;
  status: MachineStatus;
  all_secrets: boolean;
  secret_ids: string[];
  wrap_key_enc: string;
  expires_at: string;
  allowed_networks: string[];
  created_at: string;
  revoked_at: string | null;
  last_read_at: string | null;
  last_ip: string | null;
  /** Secret id -> the version number the machine got at its last read. */
  last_versions: Record<string, number>;
  known_ips: KnownIp[];
  new_ip: string | null;
  new_ip_at: string | null;
}

export interface EnvSummary {
  id: string;
  app_id: string;
  name: string;
  key_enc: string;
  revision: number;
  created_at: string;
  secrets: number;
  machines: number;
  new_ips: number;
  replacing: number;
}

export interface AppSummary {
  id: string;
  name: string;
  created_at: string;
  environments: EnvSummary[];
}

export interface Limits {
  max_value_sealed: number;
  max_batch: number;
  max_secrets: number;
  max_machines: number;
  default_expires_days: number;
  max_expires_days: number;
}

export interface Overview {
  apps: AppSummary[];
  limits: Limits;
}

export interface EnvDetailWire extends EnvSummary {
  app_name: string;
  secret_list: SecretWire[];
  machine_list: Machine[];
}

export type ReadOutcome = "ok" | "revoked" | "expired" | "ip";

export interface ReadRow {
  id: number;
  machine_id: string;
  first_at: string;
  last_at: string;
  count: number;
  ip: string | null;
  client: string | null;
  outcome: ReadOutcome;
  versions: Record<string, number>;
}

// ------------------------------------------------------------------------------- opened in the browser

export interface OpenVersion {
  id: string;
  version: number;
  created_at: string;
  value: string;
  /** The value key: needed to give a machine access later. Never leaves the browser unsealed. */
  key: Bytes;
}

export interface OpenSecret {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
  current: OpenVersion;
  previous: OpenVersion | null;
}

export interface OpenEnv {
  id: string;
  app_id: string;
  app_name: string;
  name: string;
  keys: EnvKeys;
  secrets: OpenSecret[];
  /** Secrets that did not open with this key (changed on the server, or damaged): only to delete. */
  broken: string[];
  machines: Machine[];
}

// ------------------------------------------------------------------------------- names

export const validName = (name: string) => NAME.test(name);

/** Names sort like in a .env that someone keeps tidy: by name, capitals and underscores as they come. */
export const byName = (a: { name: string }, b: { name: string }) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

// ------------------------------------------------------------------------------- machines

/** May this machine read the secret? A revoked machine reads nothing any more. */
export function reads(machine: Machine, secretId: string): boolean {
  if (machine.status === "revoked") return false;
  return machine.all_secrets || machine.secret_ids.includes(secretId);
}

/** The secrets a machine may read (or could read, for a revoked one: those are the ones to replace). */
export function readable(machine: Machine, secrets: readonly OpenSecret[]): OpenSecret[] {
  return machine.all_secrets ? [...secrets] : secrets.filter((s) => machine.secret_ids.includes(s.id));
}

export const EXPIRES_SOON_DAYS = 14;
const DAY = 86_400_000;

export type MachineState = MachineStatus | "expiring";

/** Like the status of the server, plus "expiring" for a token that stops within two weeks. */
export function machineState(machine: Machine, now: number = Date.now()): MachineState {
  if (machine.status !== "active") return machine.status;
  return Date.parse(machine.expires_at) - now <= EXPIRES_SOON_DAYS * DAY ? "expiring" : "active";
}

export function daysLeft(machine: Machine, now: number = Date.now()): number {
  return Math.max(0, Math.ceil((Date.parse(machine.expires_at) - now) / DAY));
}

// ------------------------------------------------------------------------------- replacing

export type Progress = "new" | "old" | "never";

export interface MachineProgress {
  machine: Machine;
  /** "new": its last read had the current value; "old": an older one; "never": it has not read this secret yet. */
  state: Progress;
}

/** For one secret: which machines already got the current value at their last read. */
export function progress(secret: OpenSecret, machines: readonly Machine[]): MachineProgress[] {
  return machines
    .filter((m) => reads(m, secret.id))
    .map((machine) => {
      const seen = machine.last_versions[secret.id];
      const state: Progress = seen === undefined ? "never" : seen >= secret.current.version ? "new" : "old";
      return { machine, state };
    });
}

/** The machines that would break (or have a stale value) when the old value stops working now. */
export const behind = (secret: OpenSecret, machines: readonly Machine[]) =>
  progress(secret, machines).filter((p) => p.state !== "new");

// ------------------------------------------------------------------------------- import

export type ImportState = "new" | "same" | "differs";

export interface ImportRow extends EnvEntry {
  state: ImportState;
  /** The secret that already has this name. */
  secretId?: string;
}

/** What importing these lines would do: add, nothing (same value) or replace (another value). */
export function planImport(entries: readonly EnvEntry[], secrets: readonly OpenSecret[]): ImportRow[] {
  const byNameMap = new Map(secrets.map((s) => [s.name, s]));
  return entries.map((e) => {
    const existing = byNameMap.get(e.name);
    if (!existing) return { ...e, state: "new" };
    return { ...e, state: existing.current.value === e.value ? "same" : "differs", secretId: existing.id };
  });
}

// ------------------------------------------------------------------------------- networks

/** "192.168.1.20, 10.0.0.0/24" or one per line -> a list; the server checks and normalises them. */
export function splitNetworks(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
}

/** A value on screen without showing it: as long as the value up to a point, so the length says little. */
export function masked(value: string): string {
  return "•".repeat(Math.min(12, Math.max(6, value.length)));
}

/** Pieces of at most `maxCount` items and about `maxBytes` of text, for requests that must stay small. */
export function batches<T>(items: readonly T[], size: (item: T) => number, maxBytes = 700_000, maxCount = 200): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let total = 0;
  for (const item of items) {
    const n = size(item);
    if (cur.length && (cur.length >= maxCount || total + n > maxBytes)) {
      out.push(cur);
      cur = [];
      total = 0;
    }
    cur.push(item);
    total += n;
  }
  if (cur.length) out.push(cur);
  return out;
}
