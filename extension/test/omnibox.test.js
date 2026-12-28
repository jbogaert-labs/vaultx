// Zoeken vanuit de adresbalk (lib/omnibox.js): welke logins passen, wat de adresbalk toont en wat
// Enter opent (node --test extension/test/)
const test = require("node:test");
const assert = require("node:assert/strict");
const O = require("../lib/omnibox.js");

const login = (id, name, username, ...uris) => ({ id, name, username, uris: uris.map((u) => (typeof u === "string" ? { uri: u, match: null } : u)) });
const ITEMS = [
  login("a", "GitHub", "alex", "https://github.com/login"),
  login("b", "Git server thuis", "admin", "http://192.168.1.20:3000"),
  login("c", "Café Belga", "alex@example.com", "www.belga.example"),
  login("d", "Proxmox", "root@pam", "https://pve.example.com:8006"),
  login("e", "Mail", "alex@github.example", "https://mail.example.com"),
];
const ids = (list) => list.map((i) => i.id);

test("zoekt in de naam, de site en de gebruikersnaam; de naam weegt het zwaarst", () => {
  // Begin van de naam, dan het begin van een woord of van de site, dan elders in de gebruikersnaam.
  assert.deepEqual(ids(O.search(ITEMS, "git")), ["b", "a", "e"]);
  assert.deepEqual(ids(O.search(ITEMS, "pve")), ["d"]);
  assert.deepEqual(ids(O.search(ITEMS, "root")), ["d"]);
  assert.deepEqual(ids(O.search(ITEMS, "thuis")), ["b"]);
});

test("elk woord moet passen; hoofdletters en accenten tellen niet", () => {
  assert.deepEqual(ids(O.search(ITEMS, "git thuis")), ["b"]);
  assert.deepEqual(ids(O.search(ITEMS, "GIT   alex")), ["a", "e"]);
  assert.deepEqual(ids(O.search(ITEMS, "cafe")), ["c"]);
  assert.deepEqual(O.search(ITEMS, "git bestaat-niet"), []);
});

test("zonder tekst of zonder kluis: niets", () => {
  assert.deepEqual(O.search(ITEMS, "   "), []);
  assert.deepEqual(O.search(null, "git"), []);
  assert.deepEqual(O.search(ITEMS, "git", 1).length, 1);
});

test("de adresbalk toont naam, gebruikersnaam en site, nooit meer", () => {
  const secret = { ...ITEMS[0], password: "geheim-wachtwoord", totp: "JBSWY3DPEHPK3PXP", notes: "notitie" };
  const [s] = O.suggestions([secret], "github");
  assert.deepEqual(s, { id: "a", content: "GitHub (alex)", description: "GitHub (alex) · github.com" });
  assert.equal(O.describe(ITEMS[2]), "Café Belga (alex@example.com) · belga.example");
  assert.equal(O.describe({ name: "Zonder adres", username: "", uris: [] }), "Zonder adres");
  // Een andere poort dan de gewone hoort bij de site: thuis draait veel op één host.
  assert.equal(O.describe(ITEMS[3]), "Proxmox (root@pam) · pve.example.com:8006");
  assert.equal(O.describe(ITEMS[1]), "Git server thuis (admin) · 192.168.1.20:3000");
  assert.deepEqual(O.hosts(login("p", "Poort", "", "https://app.example.com:443/x", "http://app.example.com:80")), ["app.example.com"]);
  assert.deepEqual(ids(O.search(ITEMS, "8006")), ["d"]);
});

test("Chrome leest de beschrijving als XML: tekens van XML worden omgezet, in Firefox niet", () => {
  const odd = [login("x", "R&D <intern>", "o'neil", "https://rd.example.com")];
  assert.equal(O.suggestions(odd, "r&d", { xml: true })[0].description, "R&amp;D &lt;intern&gt; (o&apos;neil) · rd.example.com");
  assert.equal(O.suggestions(odd, "r&d")[0].description, "R&D <intern> (o'neil) · rd.example.com");
  // Wat in de adresbalk komt, blijft gewone tekst op één regel.
  assert.equal(O.suggestions([login("y", "Twee\nregels", "", "https://y.example")], "twee")[0].content, "Twee regels");
});

test("twee logins met dezelfde naam en gebruikersnaam blijven uit elkaar", () => {
  const twins = [login("1", "Router", "admin", "http://10.0.0.1"), login("2", "Router", "admin", "http://10.0.0.2")];
  const list = O.suggestions(twins, "router");
  assert.deepEqual(list.map((s) => s.content), ["Router (admin)", "Router (admin) #2"]);
  assert.equal(O.resolve(twins, "Router (admin) #2", list).id, "2");
  assert.equal(O.resolve(twins, "Router (admin)", list).id, "1");
});

test("Enter zonder een voorstel te kiezen neemt de beste treffer; niets gevonden geeft null", () => {
  assert.equal(O.resolve(ITEMS, "prox", []).id, "d");
  assert.equal(O.resolve(ITEMS, "bestaat-niet", []), null);
  // Een voorstel van een login die intussen weg is: opnieuw zoeken op de tekst.
  assert.equal(O.resolve(ITEMS, "GitHub (alex)", [{ id: "weg", content: "GitHub (alex)" }]).id, "a");
});

test("Enter opent het eerste webadres van de login", () => {
  assert.equal(O.launchUrl(ITEMS[0]), "https://github.com/login");
  assert.equal(O.launchUrl(ITEMS[2]), "https://www.belga.example/");
  assert.equal(O.launchUrl(ITEMS[1]), "http://192.168.1.20:3000/");
  assert.equal(O.launchUrl({ uris: [] }), null);
});

test("geen app-adres, geen reguliere expressie en geen adres dat nooit past", () => {
  const item = login("z", "App", "u", "androidapp://com.example.app", { uri: "^https://.*\\.example\\.com/", match: 4 }, { uri: "https://nooit.example", match: 5 }, "https://wel.example/pad");
  assert.equal(O.launchUrl(item), "https://wel.example/pad");
  assert.deepEqual(O.hosts(item), ["wel.example"]);
  assert.equal(O.launchUrl(login("q", "Script", "u", "javascript:alert(1)")), null);
});
