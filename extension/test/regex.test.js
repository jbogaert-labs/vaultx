// Security review VX-26: a regular expression from a (shared) vault item can't stall the extension.
const test = require("node:test");
const assert = require("node:assert/strict");
const { uriMatches, MATCH } = require("../lib/match.js");

test("ordinary regular expressions still match", () => {
  assert.ok(uriMatches("https://example.com/log[io]n.*", MATCH.REGEX, "https://example.com/login?x=1"));
  assert.ok(!uriMatches("https://example.com/admin.*", MATCH.REGEX, "https://example.com/login"));
});

test("nested repetition and very long patterns are refused quickly", () => {
  const page = "https://example.com/" + "a".repeat(40) + "!";
  const started = Date.now();
  assert.ok(!uriMatches("https://example.com/(a+)+$", MATCH.REGEX, page));
  assert.ok(!uriMatches("https://example.com/(a|aa)*$", MATCH.REGEX, page));
  assert.ok(!uriMatches("https://example.com/" + "a?".repeat(200), MATCH.REGEX, page));
  assert.ok(Date.now() - started < 200);
});
