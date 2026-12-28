import { describe, expect, it } from "vitest";
import { searchApps, splitFavorites, type MyApp } from "./myApps";

const app = (name: string, domain: string | null = null, organization = "Home"): MyApp => ({
  application_id: name.toLowerCase(),
  organization_id: "org",
  organization_name: organization,
  name,
  url: domain ? `https://${domain}` : null,
  domain,
  login: "authentik",
  note: "",
});

const apps = [
  app("Grafana", "grafana.example.org"),
  app("Proxmox", "pve.example.org"),
  app("Wiki", null, "Family"),
  app("Uptime Kuma", "status.example.org"),
];

describe("searchApps", () => {
  it("keeps everything without a query", () => {
    expect(searchApps(apps, "  ")).toBe(apps);
  });

  it("finds on name, address and organization, whatever the case", () => {
    expect(searchApps(apps, "GRAF").map((a) => a.name)).toEqual(["Grafana"]);
    expect(searchApps(apps, "pve").map((a) => a.name)).toEqual(["Proxmox"]);
    expect(searchApps(apps, "family").map((a) => a.name)).toEqual(["Wiki"]);
  });

  it("wants every word, in any order", () => {
    expect(searchApps(apps, "kuma uptime").map((a) => a.name)).toEqual(["Uptime Kuma"]);
    expect(searchApps(apps, "kuma grafana")).toEqual([]);
  });
});

describe("splitFavorites", () => {
  it("puts the favorites first in the order they were chosen and keeps the rest as it was", () => {
    const { favorites, rest } = splitFavorites(apps, ["wiki", "grafana"]);
    expect(favorites.map((a) => a.name)).toEqual(["Wiki", "Grafana"]);
    expect(rest.map((a) => a.name)).toEqual(["Proxmox", "Uptime Kuma"]);
  });

  it("ignores a favorite that is no longer one of your apps", () => {
    const { favorites, rest } = splitFavorites(apps, ["gone"]);
    expect(favorites).toEqual([]);
    expect(rest).toHaveLength(4);
  });
});
