// Reading and writing .env files for App secrets (plugin app-geheimen): the web interface reads one to
// import it, the vaultx-secrets command writes one. No texts here: a problem carries a code.
//
// The dialect is the common one (docker compose, python-dotenv, the dotenv package of Node):
//   NAME=value            # up to the end of the line, without the comment
//   export NAME=value
//   NAME='literal, may span lines'
//   NAME="with \n, \t, \" and \\, may span lines"
// A value is taken as it is written: no ${OTHER} is filled in.

import { NAME } from "./crypto";

export interface EnvEntry {
  name: string;
  value: string;
  /** The line the entry starts on, from 1. */
  line: number;
}

export type EnvProblemCode = "noEquals" | "badName" | "unclosedQuote" | "afterQuote" | "duplicate";

export interface EnvProblem {
  line: number;
  code: EnvProblemCode;
  /** The name when there is one; never a value. */
  name?: string;
}

export interface ParsedEnv {
  entries: EnvEntry[];
  problems: EnvProblem[];
}

const ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", '"': '"', "\\": "\\", $: "$" };

/** Reads a .env. A line that cannot be read is a problem, the rest is kept. Of a name that occurs twice
 * the last value counts, as every reader does. */
export function parseEnv(source: string): ParsedEnv {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const entries = new Map<string, EnvEntry>();
  const problems: EnvProblem[] = [];
  let i = 0;
  let line = 1;
  const skipLine = () => {
    while (i < text.length && text[i] !== "\n") i++;
  };
  while (i < text.length) {
    const start = line;
    const eol = text.indexOf("\n", i);
    const raw = text.slice(i, eol < 0 ? text.length : eol);
    const lead = raw.length - raw.trimStart().length;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      i = eol < 0 ? text.length : eol + 1;
      line++;
      continue;
    }
    const m = /^(?:export\s+)?([^=\s#]+)\s*=[ \t]*/.exec(raw.slice(lead));
    const next = () => {
      skipLine();
      if (i < text.length) i++;
      line++;
    };
    if (!m) {
      problems.push({ line: start, code: trimmed.includes("=") ? "badName" : "noEquals" });
      next();
      continue;
    }
    const name = m[1];
    i += lead + m[0].length;
    let value = "";
    let ok = true;
    const quote = text[i];
    if (quote === '"' || quote === "'") {
      i++;
      let closed = false;
      while (i < text.length) {
        const ch = text[i];
        if (ch === quote) {
          closed = true;
          i++;
          break;
        }
        if (quote === '"' && ch === "\\" && i + 1 < text.length && text[i + 1] in ESCAPES) {
          value += ESCAPES[text[i + 1]];
          i += 2;
          continue;
        }
        if (ch === "\n") line++;
        value += ch;
        i++;
      }
      if (!closed) {
        problems.push({ line: start, code: "unclosedQuote", name });
        break;
      }
      const restEnd = text.indexOf("\n", i);
      const rest = text.slice(i, restEnd < 0 ? text.length : restEnd).trim();
      if (rest && !rest.startsWith("#")) {
        problems.push({ line: start, code: "afterQuote", name });
        ok = false;
      }
    } else {
      const end = eol < 0 ? text.length : eol;
      value = text.slice(i, end).replace(/(^|\s)#.*$/, "").trim();
      i = end;
    }
    next();
    if (!ok) continue;
    if (!NAME.test(name)) {
      problems.push({ line: start, code: "badName", name: name.slice(0, 64) });
      continue;
    }
    if (entries.has(name)) problems.push({ line: start, code: "duplicate", name });
    entries.delete(name);
    entries.set(name, { name, value, line: start });
  }
  return { entries: [...entries.values()], problems };
}

export type EnvFormat = "dotenv" | "docker" | "shell" | "json";
export const ENV_FORMATS: readonly EnvFormat[] = ["dotenv", "docker", "shell", "json"];

const PLAIN = /^[A-Za-z0-9_@%+=:,./-]*$/;

/** One line of a .env. Plain when it can, single quotes (literal everywhere) when it must, and double
 * quotes with \n only for a value with a newline or a single quote in it. */
export function dotenvLine(name: string, value: string): string {
  if (PLAIN.test(value)) return `${name}=${value}`;
  if (!/['\n\r]/.test(value)) return `${name}='${value}'`;
  const escaped = value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n").replaceAll("\r", "\\r");
  return `${name}="${escaped}"`;
}

/** True when dotenvLine needs double quotes: not every reader (a shell, systemd) reads those the same. */
export function needsDoubleQuotes(value: string): boolean {
  return !PLAIN.test(value) && /['\n\r]/.test(value);
}

/** A value `docker run --env-file` cannot carry: that file has no quotes, so no newline. */
export function dockerCannot(value: string): boolean {
  return /[\n\r]/.test(value);
}

export function formatEnv(entries: readonly { name: string; value: string }[], format: EnvFormat): string {
  if (format === "json") {
    return `${JSON.stringify(Object.fromEntries(entries.map((e) => [e.name, e.value])), null, 2)}\n`;
  }
  const lines = entries.map((e) => {
    if (format === "docker") return `${e.name}=${e.value}`;
    if (format === "shell") return `export ${e.name}='${e.value.replaceAll("'", "'\\''")}'`;
    return dotenvLine(e.name, e.value);
  });
  return lines.length ? `${lines.join("\n")}\n` : "";
}
