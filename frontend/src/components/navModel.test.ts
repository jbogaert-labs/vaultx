import { beforeEach, describe, expect, it } from "vitest";
import { NAV, closedGroups, isCurrent, toggleGroup, visibleNav } from "./navModel";

const paths = (isAdmin: boolean, enabled?: string[]) =>
  visibleNav(isAdmin, enabled).map((g) => [g.key, g.items.map((n) => n.to)] as const);

describe("the menu in groups", () => {
  it("lists every page once, and only the first group has no heading", () => {
    const all = NAV.flatMap((g) => g.items.map((n) => n.to));
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(24);
    expect(NAV.filter((g) => !g.label).map((g) => g.key)).toEqual(["start"]);
  });

  it("shows an administrator everything while the plugin list has not loaded", () => {
    expect(paths(true).flatMap(([, items]) => items)).toHaveLength(23);
  });

  it("hides the pages of administrators and of plugins that are off", () => {
    const seen = paths(false, ["notities", "links"]);
    expect(Object.fromEntries(seen)).toEqual({
      start: ["/"],
      personal: ["/vault", "/notes", "/links"],
      people: ["/organizations", "/teams"],
      admin: ["/audit"],
    });
  });

  it("shows the page of a plugin that is off by default only when the list says it is on", () => {
    const personal = (enabled?: string[]) => Object.fromEntries(paths(false, enabled)).personal ?? [];
    expect(personal()).not.toContain("/app-geheimen");
    expect(personal(["notities"])).not.toContain("/app-geheimen");
    expect(personal(["app-geheimen"])).toEqual(["/vault", "/app-geheimen"]);
  });

  it("leaves out a group without pages", () => {
    const keys = visibleNav(false, []).map((g) => g.key);
    expect(keys).not.toContain("apps");
  });

  it("keeps SSO as long as one of its tabs is on", () => {
    const sso = (enabled: string[]) => visibleNav(true, enabled).some((g) => g.items.some((n) => n.to === "/sso"));
    expect(sso(["sso-plugins"])).toBe(true);
    expect(sso(["npm"])).toBe(false);
  });
});

describe("isCurrent", () => {
  const vault = { to: "/vault", label: "nav.vault" };
  const dashboard = { to: "/", label: "nav.dashboard", end: true };

  it("is the page itself or a page below it", () => {
    expect(isCurrent("/vault", vault)).toBe(true);
    expect(isCurrent("/vault/", vault)).toBe(true);
    expect(isCurrent("/vault/settings", vault)).toBe(true);
    expect(isCurrent("/vaults", vault)).toBe(false);
  });

  it("is only the dashboard itself for the dashboard", () => {
    expect(isCurrent("/", dashboard)).toBe(true);
    expect(isCurrent("/audit", dashboard)).toBe(false);
  });
});

describe("folded groups", () => {
  beforeEach(() => localStorage.clear());

  it("are remembered in this browser", () => {
    expect(closedGroups()).toEqual([]);
    expect(toggleGroup([], "admin")).toEqual(["admin"]);
    expect(closedGroups()).toEqual(["admin"]);
    expect(toggleGroup(["admin", "people"], "admin")).toEqual(["people"]);
    expect(closedGroups()).toEqual(["people"]);
  });

  it("start open when what is stored is not a list", () => {
    localStorage.setItem("vaultx.nav.closed", '{"admin":true}');
    expect(closedGroups()).toEqual([]);
    localStorage.setItem("vaultx.nav.closed", "not json");
    expect(closedGroups()).toEqual([]);
  });
});
