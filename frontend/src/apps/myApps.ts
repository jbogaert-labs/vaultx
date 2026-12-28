// My apps (plugin authentik) and the favorites among them (plugin apps-favorieten): what the page My apps
// and the Go to picker share.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { usePluginOn } from "../api/hooks";
import type { Requestable } from "../components/accessRequests";

export interface MyApp {
  application_id: string;
  organization_id: string;
  organization_name: string;
  name: string;
  url: string | null;
  domain: string | null;
  login: "authentik" | "ldap" | "own" | "unknown";
  /** Uitleg van de server (Nederlands); de webinterface toont die van ``LOGIN`` in de taal van de gebruiker. */
  note: string;
}

export interface MyApps {
  authentik: boolean;
  error: string | null;
  linked: boolean;
  apps: MyApp[];
  requestable: Requestable[];
}

export const MY_APPS_KEY = ["my-apps"];
export const FAVORITE_APPS_KEY = ["app-favorites"];

/** The apps whose name, address or organization contains every word of the query, in the order given. */
export function searchApps(apps: MyApp[], query: string): MyApp[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return apps;
  return apps.filter((a) => {
    const text = `${a.name} ${a.domain ?? ""} ${a.organization_name}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** The favorites first, in the order they were chosen; the rest in the order given. */
export function splitFavorites(apps: MyApp[], favorites: string[]): { favorites: MyApp[]; rest: MyApp[] } {
  const rank = new Map(favorites.map((id, i) => [id, i]));
  const chosen = apps.filter((a) => rank.has(a.application_id));
  chosen.sort((a, b) => rank.get(a.application_id)! - rank.get(b.application_id)!);
  return { favorites: chosen, rest: apps.filter((a) => !rank.has(a.application_id)) };
}

export function useMyApps(enabled = true) {
  return useQuery({ queryKey: MY_APPS_KEY, queryFn: () => api.get<MyApps>("/api/v1/me/apps"), enabled });
}

/**
 * The ids of your favorite apps, the oldest first, and a way to flip one. With the plugin off: `on` is
 * false, the list is empty and nothing is asked from the server.
 */
export function useFavoriteApps() {
  const on = usePluginOn("apps-favorieten");
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: FAVORITE_APPS_KEY,
    queryFn: () => api.get<{ application_ids: string[] }>("/api/v1/me/apps/favorites"),
    enabled: on,
  });
  const toggle = useMutation({
    mutationFn: ({ id, favorite }: { id: string; favorite: boolean }) => {
      const path = `/api/v1/me/apps/favorites/${encodeURIComponent(id)}`;
      return favorite ? api.put<void>(path, {}) : api.delete(path);
    },
    // The star answers at once; when the server refuses, the list from the server puts it back.
    onMutate: async ({ id, favorite }) => {
      await qc.cancelQueries({ queryKey: FAVORITE_APPS_KEY });
      qc.setQueryData<{ application_ids: string[] }>(FAVORITE_APPS_KEY, (old) => {
        const ids = (old?.application_ids ?? []).filter((x) => x !== id);
        return { application_ids: favorite ? [...ids, id] : ids };
      });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: FAVORITE_APPS_KEY }),
  });
  return {
    on,
    ids: on ? (q.data?.application_ids ?? []) : [],
    toggle: (id: string, favorite: boolean) => toggle.mutate({ id, favorite }),
    error: toggle.error,
  };
}
