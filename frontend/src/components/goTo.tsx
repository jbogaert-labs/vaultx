// Go to (plugin ga-naar, Ctrl+G): one picker for every page of the menu and for your apps. Layout.tsx loads
// this file and its texts (namespace goTo) the first time someone asks for it.
import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useMe, usePluginOn } from "../api/hooks";
import { useFavoriteApps, useMyApps } from "../apps/myApps";
import { useT } from "../i18n";
import { recentStore } from "../recent";
import { QuickPicker, type PickerOption } from "./QuickPicker";
import { rankDestinations, webAddress, type Destination } from "./goToModel";
import type { NavGroup } from "./navModel";
import { SSO_TABS } from "./ssoTabs";

export interface GoToProps {
  open: boolean;
  /** The menu as this user sees it. */
  groups: NavGroup[];
  onClose: () => void;
}

// Only keys ("page:/vault", "app:<id>"), never names or addresses.
const recent = recentStore("vaultx.goTo.recent", 12);

export function GoToDialog({ open, groups, onClose }: GoToProps) {
  const t = useT();
  const navigate = useNavigate();
  const { data: me } = useMe();
  const pluginOn = {
    apps: usePluginOn("authentik"),
    ssoOverview: usePluginOn("sso-beheer"),
    ssoMigration: usePluginOn("sso-migratie"),
    ssoPlugins: usePluginOn("sso-plugins"),
  };
  // This picker only exists once someone asked for it; the page My apps shares the answer.
  const apps = useMyApps(pluginOn.apps);
  const favorites = useFavoriteApps();
  const [opened, setOpened] = useState(recent.load);

  const destinations = useMemo((): Destination[] => {
    const out: Destination[] = [];
    const page = (to: string, label: string, hint: string) => out.push({ key: `page:${to}`, kind: "page", label, hint, to });
    for (const g of groups) {
      const group = g.label ? t(g.label) : t("goTo.page");
      for (const n of g.items) {
        page(n.to, t(n.label), group);
        // The tabs of a page that have an address of their own.
        if (n.to === "/vault") page("/vault/settings", t("goTo.vaultSettings"), group);
        if (n.to === "/sso") {
          const on: Record<string, boolean> = {
            "sso-beheer": pluginOn.ssoOverview,
            "sso-migratie": pluginOn.ssoMigration,
            "sso-plugins": pluginOn.ssoPlugins,
          };
          for (const tab of SSO_TABS) {
            if (tab.to === "/sso" || !on[tab.plugin] || (tab.adminOnly && !me?.is_admin)) continue;
            page(tab.to, `${t(n.label)}: ${t(tab.label)}`, group);
          }
        }
      }
    }
    if (me) page(`/users/${me.id}`, t("shell.myAccount"), t("goTo.page"));
    const favorite = new Set(favorites.ids);
    for (const a of apps.data?.apps ?? []) {
      const to = webAddress(a.url);
      if (!to) continue;
      out.push({
        key: `app:${a.application_id}`,
        kind: "app",
        label: a.name,
        hint: a.domain ? t("goTo.appAt", { domain: a.domain }) : t("goTo.app"),
        search: a.domain ?? undefined,
        to,
        favorite: favorite.has(a.application_id),
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pluginOn is a new object every render; its values are listed
  }, [groups, t, me, apps.data, favorites.ids, pluginOn.ssoOverview, pluginOn.ssoMigration, pluginOn.ssoPlugins]);

  const byKey = useMemo(() => new Map(destinations.map((d) => [d.key, d])), [destinations]);
  const options = useCallback(
    (q: string): PickerOption[] => {
      if (!open) return [];
      return rankDestinations(destinations, q, opened).map((d) => {
        const marks = [d.favorite ? t("goTo.favorite") : "", !q.trim() && opened.includes(d.key) ? t("goTo.recent") : ""];
        return { key: d.key, label: d.label, hint: [d.hint, ...marks].filter(Boolean).join(" · ") };
      });
    },
    [open, destinations, opened, t],
  );

  return (
    <QuickPicker
      title={t("goTo.title")}
      open={open}
      inputLabel={t("goTo.inputLabel")}
      listLabel={t("goTo.listLabel")}
      placeholder={t("goTo.placeholder")}
      options={options}
      empty={(q) => t("goTo.none", { query: q.trim() })}
      footer={t("goTo.footer")}
      onPick={(o) => {
        const d = byKey.get(o.key);
        if (!d) return;
        setOpened(recent.push(d.key));
        if (d.kind === "page") void navigate(d.to);
        else window.open(d.to, "_blank", "noopener,noreferrer");
      }}
      onClose={onClose}
    />
  );
}
