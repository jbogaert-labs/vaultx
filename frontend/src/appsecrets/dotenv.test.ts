import { describe, expect, it } from "vitest";
import { dockerCannot, dotenvLine, formatEnv, needsDoubleQuotes, parseEnv } from "./dotenv";

const values = (text: string) => Object.fromEntries(parseEnv(text).entries.map((e) => [e.name, e.value]));

describe("app secrets: reading a .env", () => {
  it("reads the common forms", () => {
    const text = [
      "# database",
      "DB_HOST=db.example.com",
      "DB_PORT = 5432",
      "export DB_USER=app",
      "DB_PASSWORD=p@ss=w0rd#1   # trailing comment",
      "EMPTY=",
      "SPACES=  two words  ",
      "",
      "SINGLE='literal $HOME \\n # not a comment'",
      'DOUBLE="line one\\nline two \\"quoted\\" \\\\ \\$HOME" # comment',
      'MULTI="-----BEGIN KEY-----',
      "abc",
      '-----END KEY-----"',
      "AFTER=yes",
    ].join("\n");
    const parsed = parseEnv(text);
    expect(parsed.problems).toEqual([]);
    expect(Object.fromEntries(parsed.entries.map((e) => [e.name, e.value]))).toEqual({
      DB_HOST: "db.example.com",
      DB_PORT: "5432",
      DB_USER: "app",
      DB_PASSWORD: "p@ss=w0rd#1",
      EMPTY: "",
      SPACES: "two words",
      SINGLE: "literal $HOME \\n # not a comment",
      DOUBLE: 'line one\nline two "quoted" \\ $HOME',
      MULTI: "-----BEGIN KEY-----\nabc\n-----END KEY-----",
      AFTER: "yes",
    });
    expect(parsed.entries.find((e) => e.name === "MULTI")?.line).toBe(11);
    expect(parsed.entries.find((e) => e.name === "AFTER")?.line).toBe(14);
  });

  it("reads Windows line ends and a byte order mark", () => {
    expect(values("\uFEFFA=1\r\nB='x'\r\nC=\"y\"\r\n")).toEqual({ A: "1", B: "x", C: "y" });
  });

  it("does not fill in other variables", () => {
    expect(values("A=1\nB=${A}/x\nC=\"$A\"")).toEqual({ A: "1", B: "${A}/x", C: "$A" });
  });

  it("names what it cannot read, without a value, and keeps the rest", () => {
    const parsed = parseEnv(["GOOD=1", "just a line", "BAD-NAME=secret", "1BAD=secret", "Q='x' y", "GOOD=2", "OPEN=\"never closed", "LOST=3"].join("\n"));
    expect(parsed.entries.map((e) => [e.name, e.value])).toEqual([["GOOD", "2"]]);
    expect(parsed.problems).toEqual([
      { line: 2, code: "noEquals" },
      { line: 3, code: "badName", name: "BAD-NAME" },
      { line: 4, code: "badName", name: "1BAD" },
      { line: 5, code: "afterQuote", name: "Q" },
      { line: 6, code: "duplicate", name: "GOOD" },
      { line: 7, code: "unclosedQuote", name: "OPEN" },
    ]);
    expect(JSON.stringify(parsed.problems)).not.toContain("secret");
  });

  it("reads nothing from nothing", () => {
    expect(parseEnv("")).toEqual({ entries: [], problems: [] });
    expect(parseEnv("\n\n# only comments\n")).toEqual({ entries: [], problems: [] });
  });
});

describe("app secrets: writing a .env", () => {
  const tricky = [
    "",
    "plain-Value_1.2:3/4@x,y+z=%",
    "two words",
    "p@ss=w0rd#1",
    " # looks like a comment",
    "$HOME `id` $(id) \\n",
    'say "hi"',
    "it's",
    "line one\nline two",
    'all: \' " \\ \n \r\n $x #',
    "€ ünï",
    "-----BEGIN KEY-----\nabc\n-----END KEY-----\n",
  ];

  it("writes a file that reads back to the same values", () => {
    const entries = tricky.map((value, i) => ({ name: `V${i}`, value }));
    const back = parseEnv(formatEnv(entries, "dotenv"));
    expect(back.problems).toEqual([]);
    expect(back.entries.map((e) => e.value)).toEqual(tricky);
  });

  it("quotes only when needed, and single quotes when it can", () => {
    expect(dotenvLine("A", "abc")).toBe("A=abc");
    expect(dotenvLine("A", "")).toBe("A=");
    expect(dotenvLine("A", "two words")).toBe("A='two words'");
    expect(dotenvLine("A", "$HOME")).toBe("A='$HOME'");
    expect(dotenvLine("A", "it's")).toBe('A="it\'s"');
    expect(dotenvLine("A", "a\nb")).toBe('A="a\\nb"');
    expect(needsDoubleQuotes("it's")).toBe(true);
    expect(needsDoubleQuotes("$HOME # x")).toBe(false);
  });

  it("writes the other formats", () => {
    const entries = [
      { name: "A", value: "1" },
      { name: "B", value: "it's $x" },
    ];
    expect(formatEnv(entries, "docker")).toBe("A=1\nB=it's $x\n");
    expect(formatEnv(entries, "shell")).toBe("export A='1'\nexport B='it'\\''s $x'\n");
    expect(JSON.parse(formatEnv(entries, "json"))).toEqual({ A: "1", B: "it's $x" });
    expect(formatEnv([], "dotenv")).toBe("");
    expect(dockerCannot("a\nb")).toBe(true);
    expect(dockerCannot("a b")).toBe(false);
  });
});
