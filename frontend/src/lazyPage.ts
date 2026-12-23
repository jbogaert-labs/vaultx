// A page, or a heavy part of one, that loads when it is shown. After an update an open tab can still
// ask for file names of the previous version: then the page reloads once. Without a connection it does
// not: a reload would only replace Vault-X by the error page of the browser.

import { type ComponentProps, type ComponentType, createElement, lazy } from "react";
import { ApiError, reach, statusMessage } from "./api/client";
import { loadNamespaces } from "./i18n";

const RELOAD_KEY = "vx-chunk-reload";

/** What to do after a page did not load: the error to show, after a reload when that can help. */
export async function afterLoadError(err: unknown, reload = () => window.location.reload()): Promise<unknown> {
  try {
    const res = await reach("/health", { cache: "no-store" });
    if (!res.ok) return new ApiError(res.status, "error", statusMessage(res.status));
  } catch (offline) {
    return offline;
  }
  let reloaded = false;
  try {
    reloaded = sessionStorage.getItem(RELOAD_KEY) === "1";
    if (!reloaded) sessionStorage.setItem(RELOAD_KEY, "1");
  } catch {
    reloaded = true;
  }
  if (!reloaded) reload();
  return err;
}

let attempt = 0;

/** "Try again" after an error: pages that did not load ask for their files again. */
export function retryPages(): void {
  attempt++;
}

/** `ns`: the namespaces with its texts (src/i18n/locales/<language>/<name>.json); they load along. */
export function page<K extends string>(load: () => Promise<Record<K, ComponentType<any>>>, name: K, ns: string[] = []) {
  let failedAt: number | null = null;
  const make = () =>
    lazy(() =>
      Promise.all([load(), loadNamespaces(...ns)]).then(
        ([m]) => {
          try {
            sessionStorage.removeItem(RELOAD_KEY);
          } catch {
            /* geen opslag: niets te doen */
          }
          return { default: m[name] };
        },
        async (err: unknown) => {
          failedAt = attempt;
          throw await afterLoadError(err);
        },
      ),
    );
  let current = make();
  return function LazyPage(props: ComponentProps<ComponentType<any>>) {
    // React keeps the failure of a lazy component for good.
    if (failedAt !== null && failedAt !== attempt) {
      failedAt = null;
      current = make();
    }
    return createElement(current, props);
  };
}
