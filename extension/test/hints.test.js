// Security review VX-01: host lists from the server (autofill accounts, LDAP hosts) are suggestions only.
const test = require("node:test");
const assert = require("node:assert/strict");
const { hintedItems } = require("../lib/match.js");

const all = [
  { id: "a", name: "NPM", uris: [{ uri: "https://10.0.0.5:81" }] },
  { id: "ak", name: "Authentik", ldap: true },
  { id: "other", name: "Other" },
];
const accounts = [{ cipher_id: "a", hosts: ["npm.example.com"] }];
const ldapHosts = ["nas.example.com"];

test("a suggestion is never a candidate until it was approved on that origin", () => {
  const out = hintedItems(all, "https://npm.example.com/login", { accounts, ldapHosts, approvals: [] });
  assert.deepEqual(out.candidates, []);
  assert.deepEqual(out.hinted.map((i) => i.id), ["a"]);
  const ok = hintedItems(all, "https://npm.example.com/login", {
    accounts,
    ldapHosts,
    approvals: ["https://npm.example.com:443|a"],
  });
  assert.deepEqual(ok.candidates.map((i) => i.id), ["a"]);
  assert.deepEqual(ok.hinted, []);
});

test("an approval is bound to the origin and the item", () => {
  const approvals = ["https://evil.example.org:443|a", "https://npm.example.com:443|other"];
  const out = hintedItems(all, "https://npm.example.com/", { accounts, ldapHosts, approvals });
  assert.deepEqual(out.candidates, []);
  assert.deepEqual(out.hinted.map((i) => i.id), ["a"]);
});

test("suggestions only apply on https", () => {
  for (const url of ["http://npm.example.com/", "http://nas.example.com/"]) {
    const out = hintedItems(all, url, { accounts, ldapHosts, approvals: ["http://npm.example.com:80|a"] });
    assert.deepEqual(out, { candidates: [], hinted: [], ldap: false }, url);
  }
});

test("LDAP hosts suggest the vx:ldap items, never for the TOTP stage", () => {
  const out = hintedItems(all, "https://nas.example.com/", { accounts, ldapHosts, approvals: [] });
  assert.equal(out.ldap, true);
  assert.deepEqual(out.hinted.map((i) => i.id), ["ak"]);
  const totp = hintedItems(all, "https://nas.example.com/", { accounts, ldapHosts, approvals: [], stage: "totp" });
  assert.deepEqual(totp.hinted, []);
});

test("garbage from the server is ignored", () => {
  const out = hintedItems(all, "https://npm.example.com/", { accounts: "x", ldapHosts: null, approvals: 5 });
  assert.deepEqual(out, { candidates: [], hinted: [], ldap: false });
});

// A match only through an equivalent-domains group needs the same per-origin approval.
test("an equivalent-domains match is a suggestion with its group until approved on that origin", () => {
  const { groupMatches } = require("../lib/match.js");
  const items = [
    { id: "own", name: "Own", uris: [{ uri: "https://login.example.org" }] },
    { id: "bank", name: "Bank", uris: [{ uri: "https://bank.example.com" }] },
  ];
  const groups = [["example.com", "evil.example"]];
  const out = groupMatches(items, "https://evil.example/login", groups, []);
  assert.deepEqual(out.approved, []);
  assert.deepEqual(out.pending.map((i) => [i.id, i.group]), [["bank", ["example.com", "evil.example"]]]);
  const ok = groupMatches(items, "https://evil.example/login", groups, ["https://evil.example:443|bank"]);
  assert.deepEqual(ok.approved.map((i) => i.id), ["bank"]);
  assert.deepEqual(ok.pending, []);
  // A direct match never counts as a group match.
  assert.deepEqual(groupMatches(items, "https://bank.example.com/", groups, []).pending, []);
});
