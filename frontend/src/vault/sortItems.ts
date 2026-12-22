// The order of the list in the web vault: by name (as loaded), or the newest item first. The choice
// stays on this device.

import type { ItemView } from "./items";

export type ItemSort = "name" | "added";

const STORE = "vaultx.vault.sort";

export function readSort(): ItemSort {
  try {
    return localStorage.getItem(STORE) === "added" ? "added" : "name";
  } catch {
    return "name";
  }
}

export function saveSort(sort: ItemSort): void {
  try {
    localStorage.setItem(STORE, sort);
  } catch {
    /* private window: the choice lasts until the page closes */
  }
}

export const addedAt = (item: Pick<ItemView, "creationDate">): number => Date.parse(item.creationDate) || 0;

/** `items` comes in by name, so items added at the same moment (an import) stay in that order. */
export function sortItems<T extends Pick<ItemView, "creationDate">>(items: T[], sort: ItemSort): T[] {
  return sort === "added" ? [...items].sort((a, b) => addedAt(b) - addedAt(a)) : items;
}
