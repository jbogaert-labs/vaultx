// The organization keys of this tab (opened when the web vault loads, gone when it locks). Items of an
// organization are decrypted and encrypted with that key instead of the user key. On its own, so that
// locking (in the first download) does not pull in everything about vault items.
import type { UserKey } from "./crypto";

const ORG_KEYS = new Map<string, UserKey>();

export function setOrgKeys(keys: Map<string, UserKey>): void {
  ORG_KEYS.clear();
  for (const [id, k] of keys) ORG_KEYS.set(id, k);
}

export function forgetOrgKeys(): void {
  ORG_KEYS.clear();
}

export function orgKey(organizationId: string): UserKey | undefined {
  return ORG_KEYS.get(organizationId);
}
