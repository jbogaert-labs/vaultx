// A page, or a heavy part of one, that loads when it is shown. After an update an open tab can still
// ask for file names of the previous version: then the page reloads once.

import { type ComponentType, lazy } from "react";
import { loadNamespaces } from "./i18n";

const RELOAD_KEY = "vx-chunk-reload";

/** `ns`: the namespaces with its texts (src/i18n/locales/<language>/<name>.json); they load along. */
export function page<K extends string>(load: () => Promise<Record<K, ComponentType<any>>>, name: K, ns: string[] = []) {
  return lazy(() =>
    Promise.all([load(), loadNamespaces(...ns)]).then(
      ([m]) => {
        try {
          sessionStorage.removeItem(RELOAD_KEY);
        } catch {
          /* geen opslag: niets te doen */
        }
        return { default: m[name] };
      },
      (err: unknown) => {
        let reloaded = false;
        try {
          reloaded = sessionStorage.getItem(RELOAD_KEY) === "1";
          if (!reloaded) sessionStorage.setItem(RELOAD_KEY, "1");
        } catch {
          reloaded = true;
        }
        if (!reloaded) window.location.reload();
        throw err;
      },
    ),
  );
}
