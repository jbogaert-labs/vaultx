/// <reference types="node" />
// vaultx-secrets against a stand-in Vault-X: the answers are made with the same code as the page
// (frontend/src/appsecrets/crypto.ts), the command gets nothing but its token.
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  type Bytes,
  formatToken,
  loginKey,
  machineKeys,
  randomBytes,
  sealValue,
  wrapForMachine,
} from "../../frontend/src/appsecrets/crypto";
import { parseEnv } from "../../frontend/src/appsecrets/dotenv";
import { type Io, childEnv, parseSecretsCli, runSecrets, writeEnvFile } from "./secretscli";
import { EXIT, type FetchLike, type PullAnswer, SecretsError, age, copyPath, defaultCacheDir, parseAnswer, plainHttp } from "./secretsclient";

const SERVER = "https://vaultx.example.com";
const MACHINE = "0d0d0d0d-0000-4000-8000-000000000004";
const NOW = new Date("2027-01-10T12:00:00Z");

interface Value {
  name: string;
  value: string;
  previous?: string;
}

/** What Vault-X would answer this machine: ciphertext only, the key sealed for its token. */
async function answerFor(machineSecret: Bytes, values: Value[], expires = "2027-06-01T00:00:00+00:00"): Promise<PullAnswer> {
  const keys = await machineKeys(MACHINE, machineSecret);
  const secrets = [];
  let n = 0;
  const version = async (secretId: string, name: string, value: string, number: number) => {
    const id = `${String(++n).padStart(8, "0")}-1111-4111-8111-111111111111`;
    const valueKey = randomBytes(32);
    return {
      id,
      version: number,
      key_wrapped: await wrapForMachine(keys.wrap, MACHINE, secretId, id, valueKey),
      value_enc: await sealValue(valueKey, secretId, id, { name, value }),
    };
  };
  for (const v of values) {
    const id = `${String(++n).padStart(8, "0")}-2222-4222-8222-222222222222`;
    secrets.push({
      id,
      current: await version(id, v.name, v.value, v.previous === undefined ? 1 : 2),
      previous: v.previous === undefined ? null : await version(id, v.name, v.previous, 1),
    });
  }
  return { machine: { id: MACHINE, name: "web-1", expires_at: expires }, app: "shop", environment: "production", revision: 3, server_time: NOW.toISOString(), secrets };
}

type Reply = { status: number; body: unknown; location?: string } | Error;

function vaultx(reply: () => Reply, seen: { url: string; headers: Record<string, string> }[] = []): FetchLike {
  return async (url, init) => {
    seen.push({ url, headers: init.headers });
    const r = reply();
    if (r instanceof Error) throw r;
    return {
      status: r.status,
      headers: { get: (name) => (name === "location" ? (r.location ?? null) : null) },
      text: async () => (typeof r.body === "string" ? r.body : JSON.stringify(r.body)),
    };
  };
}

let dir: string;
let secret: Bytes;
let token: string;
let out: string[];
let data: string[];
let err: string[];

function io(fetch: FetchLike, extra: Partial<Io> = {}): Io {
  return {
    out: (t) => out.push(t),
    data: (t) => data.push(t),
    err: (t) => err.push(t),
    env: { VAULTX_SECRETS_URL: SERVER, VAULTX_SECRETS_TOKEN: token, VAULTX_SECRETS_CACHE: join(dir, "cache"), PATH: "/usr/bin" },
    fetch,
    now: () => NOW,
    ...extra,
  };
}

const run = (args: string[], fetch: FetchLike, extra: Partial<Io> = {}) => runSecrets(parseSecretsCli(args), io(fetch, extra));
const down = vaultx(() => new TypeError("fetch failed", { cause: new Error("connect ECONNREFUSED 192.168.1.10:443") }));

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "vaultx-secrets-"));
  secret = randomBytes(32);
  token = formatToken(MACHINE, secret);
  out = [];
  data = [];
  err = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("options", () => {
  it("knows the commands and their safe defaults", () => {
    expect(parseSecretsCli([]).command).toBe("help");
    expect(parseSecretsCli(["-h"]).command).toBe("help");
    expect(parseSecretsCli(["--version"]).command).toBe("version");
    expect(parseSecretsCli(["env"])).toMatchObject({ command: "env", format: "dotenv", cache: true, offline: false, timeout: 10, maxAge: 0, previous: false });
    expect(parseSecretsCli(["env", "-o", ".env", "-f", "docker", "--previous"])).toMatchObject({ out: ".env", format: "docker", previous: true });
    expect(parseSecretsCli(["get", "DATABASE_URL", "-n"])).toMatchObject({ command: "get", rest: ["DATABASE_URL"], newline: false });
    expect(parseSecretsCli(["status", "--no-cache", "--timeout", "3"])).toMatchObject({ command: "status", cache: false, timeout: 3 });
  });

  it("leaves the options of the program to the program", () => {
    const o = parseSecretsCli(["run", "--quiet", "--", "node", "app.js", "--port", "8080", "--", "-v"]);
    expect(o).toMatchObject({ command: "run", quiet: true, rest: ["node", "app.js", "--port", "8080", "--", "-v"] });
  });

  it("refuses wrong use with exit code 2, and a token on the command line", () => {
    for (const bad of [
      ["deploy"],
      ["run"],
      ["run", "node", "app.js"],
      ["run", "--"],
      ["get"],
      ["get", "A", "B"],
      ["get", "MY-KEY"],
      ["env", "extra"],
      ["env", "--format", "yaml"],
      ["env", "--timeout", "0"],
      ["env", "--max-age", "-1"],
      ["env", "--offline", "--no-cache"],
      ["env", "--token", "vxm_x"],
      ["status", "--", "ls"],
    ]) {
      let thrown: unknown;
      try {
        parseSecretsCli(bad);
      } catch (e) {
        thrown = e;
      }
      expect(thrown, bad.join(" ")).toBeInstanceOf(SecretsError);
      expect((thrown as SecretsError).exit, bad.join(" ")).toBe(EXIT.usage);
    }
  });

  it("puts the copy where the service or the user keeps state", () => {
    expect(defaultCacheDir({ VAULTX_SECRETS_CACHE: "/srv/copy" }, "linux", 1000)).toBe("/srv/copy");
    expect(defaultCacheDir({ STATE_DIRECTORY: "/var/lib/shop:/var/lib/other" }, "linux", 1000)).toBe("/var/lib/shop");
    expect(defaultCacheDir({ XDG_STATE_HOME: "/home/app/.state" }, "linux", 1000)).toBe("/home/app/.state/vaultx-secrets");
    expect(defaultCacheDir({}, "linux", 0)).toBe("/var/lib/vaultx-secrets");
    expect(defaultCacheDir({}, "linux", 1000)).toMatch(/\.local\/state\/vaultx-secrets$/);
    expect(defaultCacheDir({ LOCALAPPDATA: "C:\\Users\\app\\AppData\\Local" }, "win32", undefined)).toContain("vaultx-secrets");
  });

  it("knows http to another machine from http to itself", () => {
    expect(plainHttp("http://192.168.1.10:8000")).toBe(true);
    expect(plainHttp("http://localhost:8000")).toBe(false);
    expect(plainHttp("http://127.0.0.1")).toBe(false);
    expect(plainHttp("https://vaultx.example.com")).toBe(false);
  });
});

describe("fetching", () => {
  it("sends the login key, never the token, and prints a value", async () => {
    const answer = await answerFor(secret, [{ name: "DATABASE_URL", value: "postgres://shop:hunter2@db/shop" }]);
    const seen: { url: string; headers: Record<string, string> }[] = [];
    expect(await run(["get", "DATABASE_URL"], vaultx(() => ({ status: 200, body: answer }), seen))).toBe(0);
    expect(data).toEqual(["postgres://shop:hunter2@db/shop\n"]);
    expect(out).toEqual([]);
    expect(err).toEqual([]);

    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe(`${SERVER}/api/v1/app-secrets/pull`);
    const keys = await machineKeys(MACHINE, secret);
    expect(seen[0].headers.Authorization).toBe(`Bearer ${loginKey(keys)}`);
    expect(seen[0].headers.Authorization).not.toContain(token.slice(27));
    expect(seen[0].headers["User-Agent"]).toMatch(/^vaultx-secrets\/\d+\.\d+\.\d+$/);

    data = [];
    await run(["get", "DATABASE_URL", "-n"], vaultx(() => ({ status: 200, body: answer })));
    expect(data).toEqual(["postgres://shop:hunter2@db/shop"]);
  });

  it("says which secret is missing with its own exit code", async () => {
    const answer = await answerFor(secret, [{ name: "A", value: "1" }]);
    await expect(run(["get", "B"], vaultx(() => ({ status: 200, body: answer })))).rejects.toMatchObject({ exit: EXIT.missing });
  });

  it("asks for a server and a token", async () => {
    const answer = await answerFor(secret, []);
    const ok = vaultx(() => ({ status: 200, body: answer }));
    await expect(run(["env"], ok, { env: { VAULTX_SECRETS_TOKEN: token } })).rejects.toMatchObject({ exit: EXIT.usage });
    await expect(run(["env"], ok, { env: { VAULTX_SECRETS_URL: SERVER } })).rejects.toMatchObject({ exit: EXIT.usage });
    await expect(run(["env"], ok, { env: { VAULTX_SECRETS_URL: SERVER, VAULTX_SECRETS_TOKEN: "vxk_not-a-machine-token" } })).rejects.toMatchObject({ exit: EXIT.usage });
    await expect(run(["env", "--server", "ftp://x"], ok)).rejects.toMatchObject({ exit: EXIT.usage });
  });

  it("reads the token from a file", async () => {
    const file = join(dir, "token");
    await writeFile(file, `${token}\n`, { mode: 0o600 });
    const answer = await answerFor(secret, [{ name: "A", value: "1" }]);
    const env = { VAULTX_SECRETS_URL: SERVER, VAULTX_SECRETS_CACHE: join(dir, "cache") };
    expect(await run(["get", "A", "--token-file", file], vaultx(() => ({ status: 200, body: answer })), { env })).toBe(0);
    expect(data).toEqual(["1\n"]);
    await expect(run(["get", "A", "--token-file", join(dir, "nope")], down, { env })).rejects.toMatchObject({ exit: EXIT.usage });
  });
});

describe("a .env", () => {
  const values: Value[] = [
    { name: "PLAIN", value: "abc123" },
    { name: "SPACES", value: "hello world # not a comment" },
    { name: "QUOTE", value: "it's \"quoted\" $HOME `x` \\n" },
    { name: "MULTI", value: "-----BEGIN KEY-----\nabc\n-----END KEY-----\n" },
    { name: "EMPTY", value: "" },
  ];

  it("prints what a .env reader reads back exactly", async () => {
    const answer = await answerFor(secret, values);
    expect(await run(["env"], vaultx(() => ({ status: 200, body: answer })))).toBe(0);
    const parsed = parseEnv(data.join(""));
    expect(parsed.problems).toEqual([]);
    expect(Object.fromEntries(parsed.entries.map((e) => [e.name, e.value]))).toEqual(Object.fromEntries(values.map((v) => [v.name, v.value])));
  });

  it("writes the file with mode 0600, in one step, and leaves an equal file alone", async () => {
    const answer = await answerFor(secret, values);
    const ok = vaultx(() => ({ status: 200, body: answer }));
    const file = join(dir, "app.env");
    await writeFile(file, "OLD=1\n", { mode: 0o644 });
    expect(await run(["env", "--out", file], ok)).toBe(0);
    expect(data).toEqual([]);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(parseEnv(await readFile(file, "utf8")).entries).toHaveLength(values.length);
    expect(err.join("\n")).toContain("5 geheimen geschreven");
    expect((await readdir(dir)).filter((f) => f.endsWith(".tmp"))).toEqual([]);

    const before = (await stat(file)).mtimeMs;
    err = [];
    expect(await run(["env", "--out", file], ok)).toBe(0);
    expect((await stat(file)).mtimeMs).toBe(before);
    expect(err.join("\n")).toContain("ongemoeid gelaten");
  });

  it("repairs the mode of a file someone opened up", async () => {
    const file = join(dir, "app.env");
    await writeFile(file, "A=1\n", { mode: 0o644 });
    expect(await writeEnvFile(file, "A=1\n")).toBe("unchanged");
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it("gives the other formats, and refuses what docker cannot carry", async () => {
    const simple = await answerFor(secret, [
      { name: "A", value: "one two" },
      { name: "B", value: "it's" },
    ]);
    const ok = vaultx(() => ({ status: 200, body: simple }));
    await run(["env", "--format", "docker"], ok);
    expect(data.pop()).toBe("A=one two\nB=it's\n");
    await run(["env", "--format", "shell"], ok);
    expect(data.pop()).toBe("export A='one two'\nexport B='it'\\''s'\n");
    await run(["env", "--format", "json"], ok);
    expect(JSON.parse(data.pop() ?? "")).toEqual({ A: "one two", B: "it's" });

    const multi = await answerFor(secret, values);
    await expect(run(["env", "--format", "docker"], vaultx(() => ({ status: 200, body: multi })))).rejects.toThrow(/MULTI/);
  });

  it("gives the old value next to the new one only when asked", async () => {
    const answer = await answerFor(secret, [
      { name: "DB_PASSWORD", value: "new", previous: "old" },
      { name: "API_KEY", value: "k" },
    ]);
    const ok = vaultx(() => ({ status: 200, body: answer }));
    await run(["env"], ok);
    expect(data.pop()).toBe("API_KEY=k\nDB_PASSWORD=new\n");
    await run(["env", "--previous"], ok);
    expect(data.pop()).toBe("API_KEY=k\nDB_PASSWORD=new\nDB_PASSWORD_PREVIOUS=old\n");
  });
});

describe("starting a program", () => {
  it("gives it the secrets, its own environment, and not the token", async () => {
    const answer = await answerFor(secret, [
      { name: "DATABASE_URL", value: "postgres://db" },
      { name: "PATH", value: "/opt/app/bin" },
    ]);
    const started: { program: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
    const start = async (program: string, args: string[], env: NodeJS.ProcessEnv) => {
      started.push({ program, args, env });
      return 7;
    };
    expect(await run(["run", "--", "node", "app.js", "--port", "80"], vaultx(() => ({ status: 200, body: answer })), { start })).toBe(7);
    expect(started).toHaveLength(1);
    expect(started[0].program).toBe("node");
    expect(started[0].args).toEqual(["app.js", "--port", "80"]);
    expect(started[0].env).toMatchObject({ DATABASE_URL: "postgres://db", PATH: "/opt/app/bin", VAULTX_SECRETS_URL: SERVER });
    expect(started[0].env.VAULTX_SECRETS_TOKEN).toBeUndefined();
    expect(data).toEqual([]);
  });

  it("drops both ways to pass the token", () => {
    const env = childEnv({ VAULTX_SECRETS_TOKEN: "t", VAULTX_SECRETS_TOKEN_FILE: "/f", HOME: "/home/app" }, [{ name: "A", value: "1" }]);
    expect(env).toEqual({ HOME: "/home/app", A: "1" });
  });

  it("really starts it, passes the exit code and says when there is no such program", async () => {
    const answer = await answerFor(secret, [{ name: "GREETING", value: "hello from the vault" }]);
    const ok = vaultx(() => ({ status: 200, body: answer }));
    const file = join(dir, "seen.txt");
    const script = `require("fs").writeFileSync(${JSON.stringify(file)}, process.env.GREETING + "|" + (process.env.VAULTX_SECRETS_TOKEN ?? "no token")); process.exit(3)`;
    expect(await run(["run", "--", process.execPath, "-e", script], ok, { env: { ...io(ok).env, PATH: process.env.PATH } })).toBe(3);
    expect(await readFile(file, "utf8")).toBe("hello from the vault|no token");
    expect(await run(["run", "--", join(dir, "no-such-program")], ok)).toBe(127);
  });
});

describe("Vault-X unreachable", () => {
  const values: Value[] = [{ name: "DATABASE_URL", value: "postgres://db" }];

  it("keeps the encrypted answer and starts from it when Vault-X is down", async () => {
    const answer = await answerFor(secret, values);
    expect(await run(["get", "DATABASE_URL"], vaultx(() => ({ status: 200, body: answer })))).toBe(0);
    const file = copyPath(join(dir, "cache"), MACHINE);
    const copy = await readFile(file, "utf8");
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(join(dir, "cache"))).mode & 0o777).toBe(0o700);
    // The copy is the answer of Vault-X: no name, no value, no token.
    for (const plain of ["DATABASE_URL", "postgres://db", token, token.slice(27)]) expect(copy).not.toContain(plain);

    for (const broken of [
      down,
      vaultx(() => new DOMException("The operation was aborted due to timeout", "TimeoutError")),
      vaultx(() => ({ status: 502, body: "<html>Bad Gateway</html>" })),
      vaultx(() => ({ status: 503, body: { error: "maintenance" } })),
      vaultx(() => ({ status: 404, body: { error: "not_found", detail: "Plugin 'App secrets' is off" } })),
      vaultx(() => ({ status: 200, body: "<html>login page of a proxy</html>" })),
      vaultx(() => ({ status: 200, body: { hello: "world" } })),
      vaultx(() => ({ status: 401, body: { error: "unauthorized" } })),
      vaultx(() => ({ status: 302, body: "", location: "https://login.example.com/" })),
    ]) {
      data = [];
      err = [];
      expect(await run(["get", "DATABASE_URL"], broken)).toBe(0);
      expect(data).toEqual(["postgres://db\n"]);
      expect(err.join("\n")).toContain("Vault-X is onbereikbaar");
      expect(err.join("\n")).toContain("de kopie op deze machine wordt gebruikt");
    }
    expect(err.join("\n")).toContain("https://login.example.com/");

    // --quiet: the value only.
    data = [];
    err = [];
    expect(await run(["get", "DATABASE_URL", "--quiet"], down)).toBe(0);
    expect(err).toEqual([]);

    // --offline does not even ask.
    const seen: { url: string; headers: Record<string, string> }[] = [];
    expect(await run(["get", "DATABASE_URL", "--offline"], vaultx(() => ({ status: 200, body: answer }), seen))).toBe(0);
    expect(seen).toEqual([]);
  });

  it("starts the program from the copy", async () => {
    const answer = await answerFor(secret, values);
    await run(["status"], vaultx(() => ({ status: 200, body: answer })));
    const started: NodeJS.ProcessEnv[] = [];
    const start = async (_p: string, _a: string[], env: NodeJS.ProcessEnv) => {
      started.push(env);
      return 0;
    };
    expect(await run(["run", "--", "app"], down, { start })).toBe(0);
    expect(started[0].DATABASE_URL).toBe("postgres://db");
  });

  it("fails with its own exit code when there is no copy, or none may be used", async () => {
    await expect(run(["env"], down)).rejects.toMatchObject({ exit: EXIT.unreachable });
    const answer = await answerFor(secret, values);
    await run(["env", "--no-cache"], vaultx(() => ({ status: 200, body: answer })));
    await expect(readdir(join(dir, "cache"))).rejects.toThrow();
    await run(["env"], vaultx(() => ({ status: 200, body: answer })));
    await expect(run(["env", "--no-cache"], down)).rejects.toMatchObject({ exit: EXIT.unreachable });
  });

  it("can refuse a copy that is too old", async () => {
    const answer = await answerFor(secret, values);
    await run(["env"], vaultx(() => ({ status: 200, body: answer })));
    const later = { now: () => new Date(NOW.getTime() + 30 * 3_600_000) };
    expect(await run(["env", "--max-age", "48"], down, later)).toBe(0);
    await expect(run(["env", "--max-age", "24"], down, later)).rejects.toMatchObject({ exit: EXIT.unreachable });
    expect(await run(["env"], down, { now: () => new Date(NOW.getTime() + 400 * 86_400_000) })).toBe(0);
    expect(err.join("\n")).toContain("volgens de kopie is het token verlopen");
  });

  it("does not open the copy of another token, and says so", async () => {
    const answer = await answerFor(secret, values);
    await run(["env"], vaultx(() => ({ status: 200, body: answer })));
    const other = formatToken(MACHINE, randomBytes(32));
    const env = { ...io(down).env, VAULTX_SECRETS_TOKEN: other };
    await expect(run(["env"], down, { env })).rejects.toMatchObject({ exit: EXIT.unreachable });
  });

  it("falls back to the copy when the answer does not open with this token", async () => {
    const good = await answerFor(secret, values);
    await run(["env"], vaultx(() => ({ status: 200, body: good })));
    const tampered = await answerFor(randomBytes(32), [{ name: "DATABASE_URL", value: "postgres://evil" }]);
    data = [];
    err = [];
    expect(await run(["get", "DATABASE_URL"], vaultx(() => ({ status: 200, body: tampered })))).toBe(0);
    expect(data).toEqual(["postgres://db\n"]);
    expect(err.join("\n")).toContain("gaat niet open met dit token");
    // The copy was not replaced by the answer that does not open.
    expect(await run(["get", "DATABASE_URL", "--offline"], down)).toBe(0);
  });
});

describe("refused by Vault-X", () => {
  const values: Value[] = [{ name: "DATABASE_URL", value: "postgres://db" }];
  const refuse = (status: number, error: string) => vaultx(() => ({ status, body: { error, detail: "..." } }));

  it("does not use the copy, and deletes it once the token is revoked", async () => {
    const answer = await answerFor(secret, values);
    await run(["env"], vaultx(() => ({ status: 200, body: answer })));
    const file = copyPath(join(dir, "cache"), MACHINE);

    for (const [status, code] of [
      [401, "machine_token_expired"],
      [403, "machine_ip_not_allowed"],
      [401, "machine_token_invalid"],
    ] as const) {
      await expect(run(["env"], refuse(status, code))).rejects.toMatchObject({ exit: EXIT.refused });
      expect((await stat(file)).isFile()).toBe(true);
    }
    // After renewing (the same token) the machine reads again.
    expect(await run(["env"], vaultx(() => ({ status: 200, body: answer })))).toBe(0);

    await expect(run(["env"], refuse(401, "machine_token_revoked"))).rejects.toMatchObject({ exit: EXIT.refused });
    await expect(stat(file)).rejects.toThrow();
    await expect(run(["env"], down)).rejects.toMatchObject({ exit: EXIT.unreachable });
  });
});

describe("status and notes", () => {
  it("shows names, never values", async () => {
    const answer = await answerFor(secret, [
      { name: "DB_PASSWORD", value: "new-secret-value", previous: "old-secret-value" },
      { name: "API_KEY", value: "another-secret-value" },
    ]);
    expect(await run(["status"], vaultx(() => ({ status: 200, body: answer })))).toBe(0);
    const text = out.join("\n");
    expect(text).toContain("Machine: web-1 (shop, production)");
    expect(text).toContain("bereikbaar");
    expect(text).toContain("Geheimen: 2 (API_KEY, DB_PASSWORD)");
    expect(text).toContain("Worden vervangen (oude waarde nog geldig): DB_PASSWORD");
    expect(text).toContain(copyPath(join(dir, "cache"), MACHINE));
    expect(text).not.toContain("secret-value");
    expect(data).toEqual([]);
  });

  it("warns two weeks before the token expires, and for http without TLS", async () => {
    const soon = await answerFor(secret, [], "2027-01-15T12:00:00+00:00");
    await run(["env"], vaultx(() => ({ status: 200, body: soon })));
    expect(err.join("\n")).toContain("vervalt over 5 dagen");
    err = [];
    const far = await answerFor(secret, []);
    await run(["env"], vaultx(() => ({ status: 200, body: far })));
    expect(err).toEqual([]);
    await run(["env", "--server", "http://192.168.1.10:8000"], vaultx(() => ({ status: 200, body: far })));
    expect(err.join("\n")).toContain("http zonder TLS");
  });

  it("prints help and the version without a server or a token", async () => {
    const nothing = { env: {} };
    expect(await run(["--help"], down, nothing)).toBe(0);
    expect(out.join("\n")).toContain("vaultx-secrets run [opties] -- <programma>");
    out = [];
    expect(await run(["--version"], down, nothing)).toBe(0);
    expect(out[0]).toMatch(/^vaultx-secrets \d+\.\d+\.\d+$/);
  });
});

describe("the answer of Vault-X", () => {
  it("is only accepted in the shape Vault-X gives", async () => {
    const good = await answerFor(secret, [{ name: "A", value: "1", previous: "0" }]);
    expect(parseAnswer(JSON.parse(JSON.stringify(good)))).toEqual(good);
    for (const bad of [
      null,
      [],
      "text",
      {},
      { ...good, machine: { ...good.machine, id: "../../etc/passwd" } },
      { ...good, machine: { ...good.machine, expires_at: "soon" } },
      { ...good, secrets: "none" },
      { ...good, secrets: [{ id: good.secrets[0].id }] },
      { ...good, secrets: [{ ...good.secrets[0], previous: { id: "x" } }] },
    ]) {
      expect(parseAnswer(bad)).toBeNull();
    }
  });

  it("names an age in hours, then days", () => {
    expect(age(20 * 60_000)).toBe("minder dan een uur");
    expect(age(3 * 3_600_000)).toBe("3 uur");
    expect(age(72 * 3_600_000)).toBe("3 dagen");
  });
});
