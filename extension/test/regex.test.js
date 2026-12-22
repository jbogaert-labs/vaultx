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

test("deeper nesting, many repetitions and back-references are refused too", () => {
  const { riskyRegex } = require("../lib/match.js");
  for (const bad of ["((a+))+$", "(?:(?:a|b)+)*c", "a*a*a*a*a*b", "(a)\\1+", "(x+x+)+y", "(a+){2,}"]) {
    assert.equal(riskyRegex(bad), true, bad);
  }
  for (const ok of ["https://example\\.com/log[io]n.*", "^https://(www\\.)?example\\.com/.*$", "a{3}", "[(]+x", "\\(a+\\)+", "(?:abc)+x", "(?<n>ab)+"]) {
    assert.equal(riskyRegex(ok), false, ok);
  }
  const page = "https://example.com/" + "a".repeat(3000) + "!";
  const started = Date.now();
  assert.ok(!uriMatches("https://example.com/a*a*a*b", MATCH.REGEX, page));
  assert.ok(Date.now() - started < 2000);
});
