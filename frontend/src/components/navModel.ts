// The menu: every page in its group. Layout.tsx shows it; the Go to picker (goTo.tsx) searches the same list,
// so a page that is hidden in the menu (not an administrator, plugin off) cannot be found there either.
import { PAGE_PLUGIN, pluginOn } from "../api/hooks";

/** `label` is a translation key. */
export interface NavItem {
  to: string;
  label: string;
  end?: boolean;
  adminOnly?: boolean;
  /** A page of a plugin that is off by default: not shown until the list of plugins says it is on. */
  optIn?: boolean;
}

/** A group without a label has no heading and cannot fold: the pages everyone starts from. */
export interface NavGroup {
  key: string;
  label?: string;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  {
    key: "start",
    items: [
      { to: "/", label: "nav.dashboard", end: true },
      { to: "/mijn-apps", label: "nav.myApps" },
    ],
  },
  {
    key: "personal",
    label: "nav.groups.personal",
    items: [
      { to: "/vault", label: "nav.vault" },
      { to: "/notes", label: "nav.notes" },
      { to: "/configs", label: "nav.configs" },
      { to: "/app-geheimen", label: "nav.appSecrets", optIn: true },
      { to: "/links", label: "nav.links" },
      { to: "/browserextensies", label: "nav.browserExtensions" },
    ],
  },
  {
    key: "apps",
    label: "nav.groups.apps",
    items: [
      { to: "/catalog", label: "nav.catalog" },
      { to: "/sso", label: "nav.sso" },
      { to: "/toegang", label: "nav.access" },
      { to: "/npm", label: "nav.npm" },
    ],
  },
  {
    key: "people",
    label: "nav.groups.people",
    items: [
      { to: "/users", label: "nav.users", adminOnly: true },
      { to: "/kluizen", label: "nav.vaults", adminOnly: true },
      { to: "/organizations", label: "nav.organizations" },
      { to: "/teams", label: "nav.teams" },
    ],
  },
  {
    key: "admin",
    label: "nav.groups.admin",
    items: [
      { to: "/audit", label: "nav.audit" },
      { to: "/verloop", label: "nav.expiry" },
      { to: "/config-exports", label: "nav.configBackup", adminOnly: true },
      { to: "/systeem", label: "nav.system", adminOnly: true },
      { to: "/instellingen/integraties", label: "nav.integrations", adminOnly: true },
      { to: "/instellingen/plugins", label: "nav.plugins", adminOnly: true },
      { to: "/instellingen/huisstijl", label: "nav.houseStyle", adminOnly: true },
      { to: "/over", label: "nav.about", adminOnly: true },
    ],
  },
];

/** The groups with the pages this user may see; a group without pages is left out. */
export function visibleNav(isAdmin: boolean, enabled: string[] | undefined, nav: NavGroup[] = NAV): NavGroup[] {
  return nav
    .map((g) => ({
      ...g,
      items: g.items.filter(
        (n) => (!n.adminOnly || isAdmin) && (!n.optIn || enabled !== undefined) && pluginOn(enabled, PAGE_PLUGIN[n.to]),
      ),
    }))
    .filter((g) => g.items.length > 0);
}

/** Is this the page the address shows, or a page below it? The same rule as the links in the menu. */
export function isCurrent(pathname: string, item: NavItem): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === item.to || (!item.end && path.startsWith(`${item.to}/`));
}

const CLOSED_KEY = "vaultx.nav.closed";

/** The groups this browser folded. */
export function closedGroups(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function toggleGroup(closed: string[], key: string): string[] {
  const next = closed.includes(key) ? closed.filter((k) => k !== key) : [...closed, key];
  try {
    localStorage.setItem(CLOSED_KEY, JSON.stringify(next));
  } catch {
    /* no storage: folded for this visit only */
  }
  return next;
}
