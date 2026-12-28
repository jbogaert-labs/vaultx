import { describe, expect, it } from "vitest";
import { GO_TO_MAX, rankDestinations, webAddress, type Destination } from "./goToModel";

const page = (to: string, label: string): Destination => ({ key: `page:${to}`, kind: "page", label, hint: "Page", to });
const app = (id: string, label: string, domain: string, favorite = false): Destination => ({
  key: `app:${id}`,
  kind: "app",
  label,
  hint: domain,
  search: domain,
  to: `https://${domain}`,
  favorite,
});

const all = [
  page("/", "Dashboard"),
  page("/vault", "My vault"),
  page("/notes", "Notes"),
  page("/npm", "NPM"),
  app("1", "Grafana", "grafana.example.org"),
  app("2", "Proxmox", "pve.example.org", true),
  app("3", "Notes wiki", "wiki.example.org"),
];
const labels = (rows: Destination[]) => rows.map((d) => d.label);

describe("rankDestinations", () => {
  it("without a search term: recent first, then favorite apps, the pages in menu order, the other apps", () => {
    expect(labels(rankDestinations(all, "", ["app:1", "page:/npm", "page:/gone"]))).toEqual([
      "Grafana",
      "NPM",
      "Proxmox",
      "Dashboard",
      "My vault",
      "Notes",
      "Notes wiki",
    ]);
  });

  it("finds a page and an app by a few letters, the best match first", () => {
    expect(labels(rankDestinations(all, "not", []))).toEqual(["Notes", "Notes wiki"]);
    expect(labels(rankDestinations(all, "graf", []))).toEqual(["Grafana"]);
  });

  it("finds an app by its address, after every match on a name", () => {
    expect(labels(rankDestinations(all, "pve", []))).toEqual(["Proxmox"]);
    expect(labels(rankDestinations([...all, page("/wiki", "Wiki")], "wiki", []))).toEqual(["Wiki", "Notes wiki"]);
  });

  it("puts a recent or favorite row before an equal match", () => {
    const twins = [app("a", "Home", "a.example.org"), app("b", "Home", "b.example.org"), app("c", "Home", "c.example.org", true)];
    expect(rankDestinations(twins, "home", ["app:b"]).map((d) => d.key)).toEqual(["app:b", "app:c", "app:a"]);
  });

  it("lists nothing for letters that are nowhere, and never more than the maximum", () => {
    expect(rankDestinations(all, "xyz", [])).toEqual([]);
    const many = Array.from({ length: 200 }, (_, i) => app(String(i), `App ${i}`, `app${i}.example.org`));
    expect(rankDestinations(many, "", [])).toHaveLength(GO_TO_MAX);
    expect(rankDestinations(many, "app", [])).toHaveLength(GO_TO_MAX);
  });
});

describe("webAddress", () => {
  it("lets http and https through", () => {
    expect(webAddress("https://grafana.example.org")).toBe("https://grafana.example.org/");
    expect(webAddress(" http://10.0.0.5:3000/x ")).toBe("http://10.0.0.5:3000/x");
  });

  it("refuses everything else", () => {
    expect(webAddress(null)).toBeNull();
    expect(webAddress("")).toBeNull();
    expect(webAddress("javascript:alert(1)")).toBeNull();
    expect(webAddress("grafana.example.org")).toBeNull();
    expect(webAddress("file:///etc/passwd")).toBeNull();
  });
});
