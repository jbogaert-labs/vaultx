import { describe, expect, it } from "vitest";
import { type Machine, type OpenSecret, batches, behind, daysLeft, machineState, masked, planImport, progress, readable, reads, splitNetworks, validName } from "./model";

const key = new Uint8Array(32);
const DAY = 86_400_000;
const NOW = Date.parse("2027-01-10T12:00:00Z");

function secret(id: string, name: string, version = 1, previous = false): OpenSecret {
  const v = (n: number) => ({ id: `${id}-v${n}`, version: n, created_at: "2027-01-01T00:00:00Z", value: `${name}-${n}`, key });
  return { id, name, created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:00:00Z", current: v(version), previous: previous ? v(version - 1) : null };
}

function machine(name: string, over: Partial<Machine> = {}): Machine {
  return {
    id: name,
    name,
    status: "active",
    all_secrets: true,
    secret_ids: [],
    wrap_key_enc: "",
    expires_at: new Date(NOW + 100 * DAY).toISOString(),
    allowed_networks: [],
    created_at: "2027-01-01T00:00:00Z",
    revoked_at: null,
    last_read_at: null,
    last_ip: null,
    last_versions: {},
    known_ips: [],
    new_ip: null,
    new_ip_at: null,
    ...over,
  };
}

describe("names", () => {
  it("accepts what a shell accepts as the name of a variable", () => {
    for (const ok of ["A", "DATABASE_URL", "_private", "api_key2"]) expect(validName(ok)).toBe(true);
    for (const bad of ["", "2FA", "MY-KEY", "MY KEY", "É", "A=B", "A".repeat(129)]) expect(validName(bad)).toBe(false);
  });
});

describe("machines", () => {
  const db = secret("s1", "DB");
  const api = secret("s2", "API");

  it("reads everything, a chosen list, or nothing once revoked", () => {
    expect(reads(machine("all"), "s1")).toBe(true);
    expect(reads(machine("some", { all_secrets: false, secret_ids: ["s2"] }), "s1")).toBe(false);
    expect(reads(machine("some", { all_secrets: false, secret_ids: ["s2"] }), "s2")).toBe(true);
    expect(reads(machine("gone", { status: "revoked" }), "s1")).toBe(false);
  });

  it("lists what a revoked machine could read: those are the ones to replace", () => {
    const gone = machine("gone", { status: "revoked", all_secrets: false, secret_ids: ["s2"] });
    expect(readable(gone, [db, api]).map((s) => s.name)).toEqual(["API"]);
    expect(readable(machine("all", { status: "revoked" }), [db, api])).toHaveLength(2);
  });

  it("warns two weeks before a token expires", () => {
    const at = (days: number, over: Partial<Machine> = {}) => machine("m", { expires_at: new Date(NOW + days * DAY).toISOString(), ...over });
    expect(machineState(at(100), NOW)).toBe("active");
    expect(machineState(at(14), NOW)).toBe("expiring");
    expect(machineState(at(-1, { status: "expired" }), NOW)).toBe("expired");
    expect(machineState(at(5, { status: "revoked" }), NOW)).toBe("revoked");
    expect(daysLeft(at(2.5), NOW)).toBe(3);
    expect(daysLeft(at(-4), NOW)).toBe(0);
  });
});

describe("replacing a value", () => {
  const db = secret("s1", "DB", 3, true);
  const machines = [
    machine("new", { last_versions: { s1: 3 } }),
    machine("old", { last_versions: { s1: 2 } }),
    machine("never"),
    machine("expired-old", { status: "expired", last_versions: { s1: 2 } }),
    machine("other", { all_secrets: false, secret_ids: ["s2"], last_versions: { s2: 1 } }),
    machine("revoked", { status: "revoked", last_versions: { s1: 1 } }),
  ];

  it("says per machine that reads the secret whether it has the current value", () => {
    expect(progress(db, machines).map((p) => [p.machine.name, p.state])).toEqual([
      ["new", "new"],
      ["old", "old"],
      ["never", "never"],
      // An expired token reads nothing new, but its machine still runs with the copy it has.
      ["expired-old", "old"],
    ]);
  });

  it("lists who would be left with only the old value", () => {
    expect(behind(db, machines).map((p) => p.machine.name)).toEqual(["old", "never", "expired-old"]);
    expect(behind(db, [machines[0]])).toEqual([]);
  });
});

describe("importing a .env", () => {
  it("adds new names, leaves equal values alone and offers to replace other values", () => {
    const secrets = [secret("s1", "DB"), secret("s2", "API")];
    const rows = planImport(
      [
        { name: "DB", value: "DB-1", line: 1 },
        { name: "API", value: "other", line: 2 },
        { name: "NEW", value: "x", line: 3 },
      ],
      secrets,
    );
    expect(rows.map((r) => [r.name, r.state, r.secretId])).toEqual([
      ["DB", "same", "s1"],
      ["API", "differs", "s2"],
      ["NEW", "new", undefined],
    ]);
  });
});

describe("small helpers", () => {
  it("splits networks on lines, commas and spaces, without doubles", () => {
    expect(splitNetworks(" 192.168.1.20,\n10.0.0.0/24  192.168.1.20\n\n")).toEqual(["192.168.1.20", "10.0.0.0/24"]);
    expect(splitNetworks("")).toEqual([]);
  });

  it("hides a value without giving away its exact length", () => {
    expect(masked("")).toHaveLength(6);
    expect(masked("abcdefgh")).toHaveLength(8);
    expect(masked("x".repeat(500))).toHaveLength(12);
  });

  it("cuts a long list in requests that stay small", () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ n: i, size: 300 }));
    expect(batches(items, (i) => i.size, 1000, 200).map((b) => b.length)).toEqual([3, 3, 1]);
    expect(batches(items, (i) => i.size, 1_000_000, 3).map((b) => b.length)).toEqual([3, 3, 1]);
    // One item that is too big on its own still goes, alone.
    expect(batches([{ size: 5000 }, { size: 10 }], (i) => i.size, 1000).map((b) => b.length)).toEqual([1, 1]);
    expect(batches([], () => 1)).toEqual([]);
  });
});
