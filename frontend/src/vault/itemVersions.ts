// Earlier versions of an item. The server keeps them encrypted, as it does the item itself: this
// module decrypts them in the browser, says what changed, and puts one back as an ordinary change.

import type { UserKey } from "./crypto";
import { decryptCipher, encryptCipher, withPasswordHistory, type ItemView, type RawCipher } from "./items";

export interface RawVersion {
  id: number;
  replacedDate: string;
  reason: string;
  /** The device that made the change; null in a shared vault. */
  replacedBy: string | null;
  cipher: RawCipher;
}

export const CHANGE_KEYS = [
  "name",
  "username",
  "password",
  "totp",
  "uris",
  "passkeys",
  "notes",
  "fields",
  "card",
  "identity",
  "sshKey",
  "reprompt",
] as const;
export type ChangeKey = (typeof CHANGE_KEYS)[number];

export interface ItemVersion {
  id: number;
  replacedDate: string;
  replacedBy: string | null;
  view: ItemView;
  /** What the next version (or the item as it is now) has different. */
  changed: ChangeKey[];
}

function part(v: ItemView, key: ChangeKey): unknown {
  switch (key) {
    case "username":
    case "password":
    case "totp":
      return v.login[key];
    case "uris":
      return v.login.uris.filter((u) => u.uri);
    case "passkeys":
      return v.login.passkeys.map((p) => p.credentialId);
    default:
      return v[key];
  }
}

export function changes(before: ItemView, after: ItemView): ChangeKey[] {
  return CHANGE_KEYS.filter((k) => JSON.stringify(part(before, k)) !== JSON.stringify(part(after, k)));
}

/** Newest first, as the server sends them. */
export async function readVersions(rows: RawVersion[], item: ItemView, userKey: UserKey): Promise<ItemVersion[]> {
  const views = await Promise.all(rows.map((r) => decryptCipher(r.cipher, userKey)));
  return rows.map((r, n) => ({
    id: r.id,
    replacedDate: r.replacedDate,
    replacedBy: r.replacedBy,
    view: views[n],
    changed: changes(views[n], n === 0 ? item : views[n - 1]),
  }));
}

/**
 * The item with the content of a version. What does not belong to the content stays as it is now:
 * folder, favorite, shared vault, collections and archive. The current password goes to the history.
 */
export function restoredView(version: ItemView, item: ItemView): ItemView {
  return withPasswordHistory(
    {
      ...item,
      type: version.type,
      name: version.name,
      notes: version.notes,
      reprompt: version.reprompt,
      login: version.login,
      card: version.card,
      identity: version.identity,
      sshKey: version.sshKey,
      fields: version.fields,
    },
    item,
  );
}

/** Body for PUT /api/ciphers/{id}; the server keeps the current content as a version again. */
export const restoreBody = (version: ItemView, item: ItemView, userKey: UserKey) =>
  encryptCipher(restoredView(version, item), userKey);
