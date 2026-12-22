// Login opslaan of bijwerken na een login die je zelf typte (lib/save.js): wanneer wel, wanneer niet.
const test = require("node:test");
const assert = require("node:assert/strict");
const { propose, isNever, loginName, promptState, promptView, settle, PROMPT_WINDOW_MS, PROPOSAL_TTL_MS } = require("../lib/save.js");

const item = (id, username, password, extra = {}) => ({ id, username, password, editable: true, ...extra });

test("nieuwe site of nieuwe gebruiker: opslaan; zelfde gegevens: niets", () => {
  assert.deepEqual(propose([], { username: "jordan", password: "pw" }), { kind: "add" });
  const list = [item("a", "jordan", "pw")];
  assert.equal(propose(list, { username: "jordan", password: "pw" }), null);
  assert.equal(propose(list, { username: "JORDAN ", password: "pw" }), null, "hoofdletters en spaties tellen niet");
  assert.deepEqual(propose(list, { username: "ander", password: "pw2" }), { kind: "add" });
  assert.equal(propose([], { username: "jordan", password: "" }), null, "zonder wachtwoord niets");
});

test("ander wachtwoord voor een bekende gebruiker: bijwerken (niet als het item niet bewerkbaar is)", () => {
  const list = [item("a", "jordan", "oud"), item("b", "piet", "x")];
  assert.deepEqual(propose(list, { username: "jordan", password: "nieuw" }), { kind: "update", itemId: "a" });
  assert.equal(propose([item("a", "jordan", "oud", { editable: false })], { username: "jordan", password: "nieuw" }), null);
  // Twee items met dezelfde gebruikersnaam: niet raden.
  assert.equal(propose([item("a", "jordan", "1"), item("b", "jordan", "2")], { username: "jordan", password: "3" }), null);
});

test("zonder gebruikersnaam (enkel een wachtwoordveld): één item bijwerken, bij meerdere niets", () => {
  assert.deepEqual(propose([item("a", "jordan", "oud")], { username: "", password: "nieuw" }), { kind: "update", itemId: "a" });
  assert.equal(propose([item("a", "jordan", "oud")], { username: "", password: "oud" }), null);
  assert.equal(propose([item("a", "j", "1"), item("b", "p", "2")], { username: "", password: "3" }), null);
  assert.deepEqual(propose([], { username: "", password: "x" }), { kind: "add" });
});

test("wachtwoord wijzigen (oud, nieuw) en registreren (nieuw, bevestigen)", () => {
  const list = [item("a", "jordan", "oud"), item("b", "piet", "ander")];
  assert.deepEqual(propose(list, { username: "", password: "oud", newPassword: "nieuw" }), { kind: "update", itemId: "a" });
  assert.deepEqual(propose(list, { username: "piet", password: "", newPassword: "nieuw" }), { kind: "update", itemId: "b" });
  assert.equal(propose(list, { username: "jordan", password: "oud", newPassword: "oud" }), null, "zelfde wachtwoord");
  assert.deepEqual(propose([], { username: "nieuw", password: "", newPassword: "pw" }), { kind: "add" });
});

test("instellingen: niet vragen om op te slaan of bij te werken", () => {
  assert.equal(propose([], { username: "j", password: "p" }, { askAdd: false }), null);
  assert.equal(propose([item("a", "j", "oud")], { username: "j", password: "nieuw" }, { askUpdate: false }), null);
  assert.deepEqual(propose([item("a", "j", "oud")], { username: "j", password: "nieuw" }, { askAdd: false }), { kind: "update", itemId: "a" });
});

test("nooit voor deze site: het domein en zijn subdomeinen", () => {
  const list = ["voorbeeld.be", "Bank.example"];
  assert.ok(isNever(list, "voorbeeld.be"));
  assert.ok(isNever(list, "login.voorbeeld.be"));
  assert.ok(isNever(list, "bank.example"));
  assert.ok(!isNever(list, "nietvoorbeeld.be"));
  assert.ok(!isNever(list, "voorbeeld.be.evil.com"));
  assert.ok(!isNever(null, "voorbeeld.be"));
});

test("vraag in de pagina: kort na de login, niet als het loginformulier terugkwam", () => {
  const at = 1_000_000;
  const p = { id: "v1", kind: "add", origin: "https://a.example", host: "a.example", username: "jordan", at };
  const page = (extra = {}) => ({ origin: "https://a.example", login: false, otp: false, ...extra });
  assert.equal(promptState(p, page(), at + 500), "show");
  assert.equal(promptState(p, page({ origin: "https://app.example" }), at + 500), "show", "na een redirect naar de app");
  assert.equal(promptState(p, page({ login: true }), at + 500), "failed", "zelfde site toont het formulier weer");
  assert.equal(promptState(p, page({ origin: "https://b.example", login: true }), at + 500), "wait");
  assert.equal(promptState(p, page({ otp: true }), at + 500), "wait", "eerst de tweestapscode");
  assert.equal(promptState(p, page(), at + PROMPT_WINDOW_MS + 1), "no", "te lang geleden");
  assert.equal(promptState(p, page(), at - 1), "no");
  assert.equal(promptState({ ...p, quiet: true }, page(), at + 500), "no", "na een mislukte login");
  assert.equal(promptState(p, page(), at + 500, { askInPage: false }), "no", "instelling uit");
  assert.equal(promptState(null, page(), at), "no");
});

test("vraag in de pagina: nooit het wachtwoord, op een andere site enkel de host", () => {
  const p = {
    id: "v1", kind: "update", itemId: "i1", itemName: "Mijn NAS", origin: "https://a.example",
    host: "a.example", hostname: "a.example", username: "jordan", password: "geheim", at: 5,
  };
  const same = promptView(p, "https://a.example");
  assert.deepEqual(same, {
    id: "v1", kind: "update", name: "Mijn NAS", address: "https://a.example", host: "a.example", username: "jordan", itemName: "Mijn NAS",
  });
  assert.deepEqual(promptView(p, "https://app.example"), {
    id: "v1", kind: "update", name: "", address: "https://a.example", host: "a.example", username: "", itemName: "",
  });
  assert.ok(!JSON.stringify(promptView(p, "https://a.example")).includes("geheim"));
  assert.equal(promptView({ ...p, id: undefined }, null).id, "5", "oud voorstel zonder id");
});

test("een nieuwe login: naam en adres van de site zelf, altijd te zien", () => {
  const p = { id: "v2", kind: "add", name: "nas.example", origin: "https://nas.example:5001", host: "nas.example:5001", hostname: "nas.example", username: "jordan", at: 5 };
  for (const page of [p.origin, "https://app.example"]) {
    const v = promptView(p, page);
    assert.deepEqual([v.name, v.address], ["nas.example", "https://nas.example:5001"], page);
  }
  // Twee apps op dezelfde host: de tweede krijgt de poort in de naam, niet de naam van de eerste.
  const page = new URL("https://nas.example:5001/login");
  assert.equal(loginName(page, []), "nas.example");
  assert.equal(loginName(page, ["Andere app", "NAS.example "]), "nas.example:5001");
  assert.equal(loginName(new URL("https://a.example/"), ["a.example"]), "a.example", "geen poort om toe te voegen");
});

test("verlopen voorstel: het wachtwoord gaat weg, wat er gevraagd werd blijft", () => {
  const at = 1_000_000;
  const p = { id: "v1", kind: "add", origin: "https://a.example", host: "a.example", username: "jordan", password: "geheim", at };
  assert.equal(settle(p, at + PROPOSAL_TTL_MS - 1), p);
  const old = settle(p, at + PROPOSAL_TTL_MS);
  assert.deepEqual(old, { id: "v1", kind: "add", origin: "https://a.example", host: "a.example", username: "jordan", at, expired: true });
  assert.equal(settle(old, at + 1), old, "blijft verlopen");
  assert.equal(settle(null, at), null);
  assert.equal(promptState(old, { origin: "https://a.example" }, at + 500), "no", "geen vraag meer in de pagina");
});
