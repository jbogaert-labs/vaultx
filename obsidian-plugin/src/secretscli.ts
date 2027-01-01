/// <reference types="node" />
// vaultx-secrets (plugin app-geheimen): servers, containers and scripts get their secrets from
// Vault-X with the token of the machine, instead of from a loose .env file.
//
//   export VAULTX_SECRETS_URL=https://vaultx.example.com
//   export VAULTX_SECRETS_TOKEN=vxm_...            (or --token-file /path/to/file)
//   node vaultx-secrets.mjs run -- ./start-my-app  (the secrets as environment variables)
//   node vaultx-secrets.mjs env --out .env         (a .env with mode 0600)
//   node vaultx-secrets.mjs get DATABASE_URL
//
// The token never leaves this machine: Vault-X gets a login key derived from it and answers with
// ciphertext that only the token opens. The answer is kept as a copy (still encrypted); when Vault-X
// is unreachable the copy is used, so an app never fails to start because of Vault-X.

import { spawn } from "node:child_process";
import { chmod, readFile, stat } from "node:fs/promises";
import { constants } from "node:os";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { NAME } from "../../frontend/src/appsecrets/crypto";
import { ENV_FORMATS, type EnvFormat, dockerCannot, formatEnv } from "../../frontend/src/appsecrets/dotenv";
import secretsInfo from "../secrets.json";
import type { Http } from "./api";
import {
  EXIT,
  type Entry,
  type FetchLike,
  type Loaded,
  SecretsError,
  age,
  cleanServer,
  copyPath,
  defaultCacheDir,
  keysOf,
  load,
  plainHttp,
  readCopy,
  readToken,
  writePrivate,
} from "./secretsclient";
import { numberLocale, pt } from "./texts";
import { latestRelease, updateNotice } from "./updatecheck";

/** Version of the command; in secrets.json, so the web interface can show it next to the download. */
export const SECRETS_VERSION = secretsInfo.version;
const TOOL = "vaultx-secrets";
const DAY = 86_400_000;
/** From this many days before the token expires, every run says so. */
export const EXPIRY_WARNING_DAYS = 14;

const COMMANDS = ["run", "env", "get", "status", "help", "version"] as const;
type Command = (typeof COMMANDS)[number];

export interface SecretsOptions {
  command: Command;
  /** run: the program and its arguments; get: the name. */
  rest: string[];
  server?: string;
  tokenFile?: string;
  cacheDir?: string;
  cache: boolean;
  offline: boolean;
  timeout: number;
  maxAge: number;
  previous: boolean;
  quiet: boolean;
  out?: string;
  format: EnvFormat;
  newline: boolean;
}

const OPTIONS = {
  server: { type: "string" },
  "token-file": { type: "string" },
  "cache-dir": { type: "string" },
  "no-cache": { type: "boolean" },
  offline: { type: "boolean" },
  timeout: { type: "string" },
  "max-age": { type: "string" },
  previous: { type: "boolean" },
  quiet: { type: "boolean", short: "q" },
  out: { type: "string", short: "o" },
  format: { type: "string", short: "f" },
  "no-newline": { type: "boolean", short: "n" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

const usage = (text: string) => new SecretsError(text, EXIT.usage);

export function parseSecretsCli(argv: string[]): SecretsOptions {
  // Everything after "--" is the program of `run`, with options of its own.
  const cut = argv.indexOf("--");
  const own = cut < 0 ? argv : argv.slice(0, cut);
  const program = cut < 0 ? [] : argv.slice(cut + 1);
  let parsed: ReturnType<typeof parseArgs<{ args: string[]; allowPositionals: true; options: typeof OPTIONS }>>;
  try {
    parsed = parseArgs({ args: own, allowPositionals: true, options: OPTIONS });
  } catch (err) {
    throw usage(pt("secrets.wrongUse", { v: err instanceof Error ? err.message : String(err) }));
  }
  const { values, positionals } = parsed;
  const number = (raw: string | undefined, fallback: number, name: string, min: number, max: number) => {
    if (raw === undefined) return fallback;
    const n = Number(raw);
    if (!raw.trim() || !Number.isFinite(n) || n < min || n > max) throw usage(pt("secrets.mustBeANumber", { name, min, max }));
    return n;
  };
  const format = (values.format ?? "dotenv") as EnvFormat;
  if (!ENV_FORMATS.includes(format)) throw usage(pt("secrets.unknownFormat", { format, formats: ENV_FORMATS.join(", ") }));
  const base = {
    server: values.server,
    tokenFile: values["token-file"],
    cacheDir: values["cache-dir"],
    cache: !values["no-cache"],
    offline: !!values.offline,
    timeout: number(values.timeout, 10, "timeout", 1, 300),
    maxAge: number(values["max-age"], 0, "max-age", 0, 87_600),
    previous: !!values.previous,
    quiet: !!values.quiet,
    out: values.out,
    format,
    newline: !values["no-newline"],
  };
  if (values.help) return { ...base, command: "help", rest: [] };
  if (values.version) return { ...base, command: "version", rest: [] };
  const [command, ...rest] = positionals;
  if (!command) return { ...base, command: "help", rest: [] };
  if (!(COMMANDS as readonly string[]).includes(command)) throw usage(pt("secrets.unknownCommand", { command }));
  if (base.offline && !base.cache) throw usage(pt("secrets.offlineNeedsCache"));
  if (command === "run") {
    if (rest.length) throw usage(pt("secrets.runNeedsDashes"));
    if (!program.length) throw usage(pt("secrets.runNeedsProgram"));
    return { ...base, command, rest: program };
  }
  if (program.length) throw usage(pt("secrets.tooMany", { v: program.join(" ") }));
  if (command === "get") {
    if (rest.length !== 1) throw usage(pt("secrets.getNeedsName"));
    if (!NAME.test(rest[0])) throw usage(pt("secrets.badName", { name: rest[0] }));
    return { ...base, command, rest };
  }
  if (rest.length) throw usage(pt("secrets.tooMany", { v: rest.join(" ") }));
  return { ...base, command: command as Command, rest: [] };
}

// ------------------------------------------------------------------------------- what comes out

/** The values a program gets: the current ones, and with --previous the old one as NAME_PREVIOUS. */
export function entriesFor(loaded: Loaded, previous: boolean): Entry[] {
  const out = [...loaded.opened.entries];
  if (previous) {
    const taken = new Set(out.map((e) => e.name));
    for (const old of loaded.opened.previous) {
      const name = `${old.name}_PREVIOUS`;
      if (NAME.test(name) && !taken.has(name)) out.push({ name, value: old.value });
    }
  }
  return out;
}

/** The environment of the program: yours, plus the secrets, minus the token (the program has no use for it). */
export function childEnv(base: NodeJS.ProcessEnv, entries: readonly Entry[]): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...base };
  delete env.VAULTX_SECRETS_TOKEN;
  delete env.VAULTX_SECRETS_TOKEN_FILE;
  for (const e of entries) env[e.name] = e.value;
  return env;
}

/** Writes the file with mode 0600, in one step. Leaves a file alone that already says the same. */
export async function writeEnvFile(path: string, content: string, plat: string = process.platform): Promise<"written" | "unchanged"> {
  const file = resolve(path);
  try {
    if ((await readFile(file, "utf8")) === content) {
      if (plat !== "win32" && ((await stat(file)).mode & 0o777) !== 0o600) await chmod(file, 0o600);
      return "unchanged";
    }
  } catch {
    /* not there yet, or not readable: write it */
  }
  await writePrivate(file, content);
  return "written";
}

export interface Io {
  /** A line of text for the person. */
  out: (text: string) => void;
  /** The data itself (a value, a .env), exactly as it is. */
  data: (text: string) => void;
  /** Notes and errors: never mixed with the data. */
  err: (text: string) => void;
  env: NodeJS.ProcessEnv;
  fetch?: FetchLike;
  now?: () => Date;
  /** Starts the program of `run` and gives its exit code. */
  start?: (program: string, args: string[], env: NodeJS.ProcessEnv) => Promise<number>;
}

const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT", "SIGUSR1", "SIGUSR2"] as const;

/** Runs the program with the terminal of this command; signals go through, its exit code comes back. */
export function startProgram(program: string, args: string[], env: NodeJS.ProcessEnv): Promise<number> {
  return new Promise((done) => {
    const child = spawn(program, args, { stdio: "inherit", env });
    const handlers = SIGNALS.map((signal) => {
      const handler = () => void child.kill(signal);
      process.on(signal, handler);
      return [signal, handler] as const;
    });
    const finish = (code: number) => {
      for (const [signal, handler] of handlers) process.off(signal, handler);
      done(code);
    };
    child.on("error", (err: NodeJS.ErrnoException) => {
      process.stderr.write(`vaultx-secrets: ${pt("secrets.cannotStart", { program, reason: err.message })}\n`);
      finish(err.code === "ENOENT" ? 127 : 126);
    });
    child.on("exit", (code, signal) => finish(code ?? 128 + (signal ? (constants.signals[signal] ?? 0) : 0)));
  });
}

function date(iso: string): string {
  return new Intl.DateTimeFormat(numberLocale(), { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}

const nodeHttp: Http = async (req) => {
  const r = await fetch(req.url, { method: req.method, headers: req.headers, signal: AbortSignal.timeout(5000) });
  const bytes = await r.arrayBuffer();
  return { status: r.status, text: new TextDecoder().decode(bytes), bytes, headers: {} };
};

async function status(loaded: Loaded, o: SecretsOptions, server: string, cacheDir: string, io: Io): Promise<void> {
  const now = (io.now ?? (() => new Date()))();
  const { answer, opened } = loaded;
  io.out(pt("secrets.status.machine", { machine: answer.machine.name, app: answer.app, environment: answer.environment }));
  io.out(
    loaded.source === "vaultx"
      ? pt("secrets.status.reachable", { server })
      : pt("secrets.status.unreachable", { server, why: loaded.why ?? "" }),
  );
  const left = Math.ceil((Date.parse(answer.machine.expires_at) - now.getTime()) / DAY);
  io.out(
    left > 0
      ? pt("secrets.status.expires", { when: date(answer.machine.expires_at), count: left })
      : pt("secrets.status.expired", { when: date(answer.machine.expires_at) }),
  );
  // Names only: a status line ends up in logs.
  io.out(pt("secrets.status.secrets", { count: opened.entries.length, names: opened.entries.map((e) => e.name).join(", ") || "-" }));
  if (opened.previous.length) io.out(pt("secrets.status.replacing", { names: opened.previous.map((e) => e.name).join(", ") }));
  if (o.cache) {
    const copy = await readCopy(cacheDir, answer.machine.id);
    io.out(
      copy
        ? pt("secrets.status.copy", { file: copyPath(cacheDir, answer.machine.id), when: date(copy.fetched_at) })
        : pt("secrets.status.noCopy", { dir: cacheDir }),
    );
  } else {
    io.out(pt("secrets.status.cacheOff"));
  }
  if (loaded.source === "vaultx" && !io.fetch) {
    const notice = updateNotice(TOOL, SECRETS_VERSION, server, await latestRelease(nodeHttp, server, TOOL));
    if (notice) io.out(notice);
  }
}

export async function runSecrets(o: SecretsOptions, io: Io): Promise<number> {
  if (o.command === "help") {
    io.out(pt("secrets.help", { version: SECRETS_VERSION }));
    return EXIT.ok;
  }
  if (o.command === "version") {
    io.out(`${TOOL} ${SECRETS_VERSION}`);
    return EXIT.ok;
  }
  const note = (text: string) => {
    if (!o.quiet) io.err(`vaultx-secrets: ${text}`);
  };
  const server = cleanServer(o.server ?? io.env.VAULTX_SECRETS_URL);
  const keys = await keysOf(await readToken(io.env, o.tokenFile));
  const cacheDir = o.cacheDir ? resolve(o.cacheDir) : defaultCacheDir(io.env);
  if (plainHttp(server)) note(pt("secrets.plainHttp"));
  const now = io.now ?? (() => new Date());
  const loaded = await load({
    server,
    keys,
    version: SECRETS_VERSION,
    cacheDir,
    cache: o.cache,
    offline: o.offline,
    timeoutMs: o.timeout * 1000,
    maxAgeHours: o.maxAge,
    fetch: io.fetch,
    now,
    note,
  });
  const left = Math.ceil((Date.parse(loaded.answer.machine.expires_at) - now().getTime()) / DAY);
  if (left <= 0) note(pt("secrets.tokenExpiredCopy", { when: date(loaded.answer.machine.expires_at) }));
  else if (left <= EXPIRY_WARNING_DAYS) note(pt("secrets.tokenExpiresSoon", { count: left }));

  if (o.command === "status") {
    await status(loaded, o, server, cacheDir, io);
    return EXIT.ok;
  }
  const entries = entriesFor(loaded, o.previous);
  if (o.command === "get") {
    const found = entries.find((e) => e.name === o.rest[0]);
    if (!found) throw new SecretsError(pt("secrets.notFound", { name: o.rest[0] }), EXIT.missing);
    io.data(o.newline ? `${found.value}\n` : found.value);
    return EXIT.ok;
  }
  if (o.command === "env") {
    if (o.format === "docker") {
      const bad = entries.filter((e) => dockerCannot(e.value)).map((e) => e.name);
      if (bad.length) throw new SecretsError(pt("secrets.dockerCannot", { names: bad.join(", ") }));
    }
    const content = formatEnv(entries, o.format);
    if (!o.out) {
      io.data(content);
      return EXIT.ok;
    }
    const result = await writeEnvFile(o.out, content);
    note(pt(result === "written" ? "secrets.envWritten" : "secrets.envUnchanged", { file: resolve(o.out), count: entries.length }));
    return EXIT.ok;
  }
  const [program, ...args] = o.rest;
  return (io.start ?? startProgram)(program, args, childEnv(io.env, entries));
}

export async function main(argv: string[]): Promise<number> {
  const io: Io = {
    out: (text) => void process.stdout.write(`${text}\n`),
    data: (text) => void process.stdout.write(text),
    err: (text) => void process.stderr.write(`${text}\n`),
    env: process.env,
  };
  try {
    return await runSecrets(parseSecretsCli(argv), io);
  } catch (err) {
    if (err instanceof SecretsError) {
      io.err(`vaultx-secrets: ${err.message}`);
      return err.exit;
    }
    throw err;
  }
}
