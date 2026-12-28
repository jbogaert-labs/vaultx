// Go to (plugin ga-naar): what the picker lists and in which order. Without React, so a test can read it.
import { fuzzyScore } from "../fuzzy";

export interface Destination {
  /** "page:/vault" or "app:<id>": also what this device remembers as opened recently. */
  key: string;
  kind: "page" | "app";
  label: string;
  /** The grey line under the label: the group of a page, the address of an app. */
  hint: string;
  /** More text to find it by (the address of an app). */
  search?: string;
  /** A path in Vault-X for a page, the address of an app. */
  to: string;
  favorite?: boolean;
}

/** The address of an app when the picker may open it: http or https only (never a scheme like javascript:). */
export function webAddress(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/** Shown without a search term, and the most rows the picker ever lists. */
export const GO_TO_MAX = 60;
/** How many recently opened rows come first without a search term. */
export const GO_TO_RECENT = 5;

/**
 * The rows for this search term. Without one: what was opened recently on this device, then the favorite
 * apps, the pages in the order of the menu and the other apps. With one: the best match first; a recent or
 * favorite row wins from an equal match, and a page from an app.
 */
export function rankDestinations(all: Destination[], query: string, recent: string[]): Destination[] {
  const q = query.trim();
  const age = new Map(recent.map((key, i) => [key, i]));
  if (!q) {
    const first = recent
      .slice(0, GO_TO_RECENT)
      .map((key) => all.find((d) => d.key === key))
      .filter((d): d is Destination => d !== undefined);
    const taken = new Set(first.map((d) => d.key));
    const left = all.filter((d) => !taken.has(d.key));
    return [
      ...first,
      ...left.filter((d) => d.kind === "app" && d.favorite),
      ...left.filter((d) => d.kind === "page"),
      ...left.filter((d) => d.kind === "app" && !d.favorite),
    ].slice(0, GO_TO_MAX);
  }
  return all
    .map((d, i) => {
      // The name counts most; the address of an app finds it too, but never before a match on a name.
      const byName = fuzzyScore(d.label, q);
      const byAddress = d.search ? fuzzyScore(d.search, q) : -1;
      const score = byName >= 0 ? byName + 1000 : byAddress;
      const bonus = (age.has(d.key) ? 2 : 0) + (d.favorite ? 1 : 0);
      return { d, i, score, bonus };
    })
    .filter((x) => x.score >= 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.bonus - a.bonus ||
        Number(b.d.kind === "page") - Number(a.d.kind === "page") ||
        a.i - b.i,
    )
    .slice(0, GO_TO_MAX)
    .map((x) => x.d);
}
