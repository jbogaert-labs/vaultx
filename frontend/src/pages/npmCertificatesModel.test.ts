import { describe, expect, it } from "vitest";
import {
  type CertRow,
  daysLeft,
  deleteBody,
  initialChoice,
  isExpired,
  keepChoice,
  npmTime,
  toggle,
  toggleAll,
  unusedCertificates,
} from "./npmCertificatesModel";

const NOW = Date.UTC(2026, 11, 28, 12, 0, 0);

/** `usedBy` null: de server zegt niet wie het certificaat gebruikt. */
const cert = (id: number, label: string, expires: unknown, usedBy: string[] | null = [], extra: Partial<CertRow> = {}): CertRow => ({
  id,
  label,
  domain_names: [`${label}.example.com`],
  provider: "letsencrypt",
  expires_on: expires,
  ...(usedBy ? { used_by: usedBy } : {}),
  ...extra,
});

describe("vervaldatum van NPM", () => {
  it("leest de datum van NPM als UTC, en ook ISO 8601", () => {
    expect(npmTime("2027-01-01 00:00:00")).toBe(Date.UTC(2027, 0, 1));
    expect(npmTime("2027-01-01T00:00:00.000Z")).toBe(Date.UTC(2027, 0, 1));
    expect(npmTime("2027-01-01T01:00:00+01:00")).toBe(Date.UTC(2027, 0, 1));
    expect(npmTime(" 2027-01-01 00:00:00 ")).toBe(Date.UTC(2027, 0, 1));
  });

  it("geeft null voor wat geen datum is", () => {
    for (const value of [undefined, null, "", "  ", "binnenkort", 1767225600, {}]) expect(npmTime(value)).toBeNull();
  });

  it("telt de dagen en noemt vervallen wat voorbij is, ook als dat nog geen halve dag is", () => {
    expect(daysLeft("2027-01-27 12:00:00", NOW)).toBe(30);
    expect(daysLeft("2026-12-18 12:00:00", NOW)).toBe(-10);
    expect(daysLeft("geen datum", NOW)).toBeNull();
    // Vijf uur geleden vervallen: afgerond nul dagen, maar wel vervallen.
    expect(daysLeft("2026-12-28 07:00:00", NOW)).toBe(-0);
    expect(isExpired("2026-12-28 07:00:00", NOW)).toBe(true);
    expect(isExpired("2026-12-28 17:00:00", NOW)).toBe(false);
    expect(isExpired(undefined, NOW)).toBe(false);
  });
});

describe("certificaten die niemand gebruikt (backlog 285)", () => {
  const rows = [
    cert(1, "wiki", "2027-03-01 00:00:00", ["proxy host wiki.example.com"]),
    cert(2, "oud", "2026-06-01 00:00:00"),
    cert(3, "nieuw", "2027-02-01 00:00:00"),
    cert(4, "ouder", "2025-01-01 00:00:00", [], { provider: "other" }),
    cert(5, "zonder-datum", undefined),
    cert(6, "bijna", "2026-12-30 00:00:00"),
    cert(7, "uit", "2026-01-01 00:00:00", ["stream :2222"]),
    cert(8, "onbekend", "2026-01-01 00:00:00", null),
  ];

  it("houdt enkel de certificaten zonder host over, het langst vervallen eerst en zonder datum laatst", () => {
    const list = unusedCertificates(rows, NOW);
    expect(list.map((c) => c.label)).toEqual(["ouder", "oud", "bijna", "nieuw", "zonder-datum"]);
    expect(list.map((c) => c.expired)).toEqual([true, true, false, false, false]);
    expect(list[0]).toMatchObject({ id: 4, letsEncrypt: false, domains: ["ouder.example.com"], expires: Date.UTC(2025, 0, 1) });
    expect(list[4]).toMatchObject({ id: 5, letsEncrypt: true, expires: null });
  });

  it("telt een certificaat op een uitgeschakelde host of een stream, of zonder antwoord van de server, als in gebruik", () => {
    const ids = unusedCertificates(rows, NOW).map((c) => c.id);
    expect(ids).not.toContain(1);
    expect(ids).not.toContain(7);
    expect(ids).not.toContain(8);
  });

  it("sorteert gelijke data op naam", () => {
    const same = [cert(2, "b", "2026-06-01 00:00:00"), cert(1, "a", "2026-06-01 00:00:00")];
    expect(unusedCertificates(same, NOW).map((c) => c.label)).toEqual(["a", "b"]);
  });

  it("vinkt vooraf enkel aan wat vervallen is", () => {
    expect(initialChoice(unusedCertificates(rows, NOW))).toEqual([4, 2]);
    expect(initialChoice(unusedCertificates([cert(3, "nieuw", "2027-02-01 00:00:00")], NOW))).toEqual([]);
  });

  it("zet één vinkje of alle vinkjes om", () => {
    const list = unusedCertificates(rows, NOW);
    expect(toggle([4, 2], 2)).toEqual([4]);
    expect(toggle([4], 6)).toEqual([4, 6]);
    expect(toggleAll(list, [4, 2])).toEqual([4, 2, 6, 3, 5]);
    expect(toggleAll(list, [4, 2, 6, 3, 5])).toEqual([]);
    expect(toggleAll([], [])).toEqual([]);
  });

  it("houdt je keuze bij na verversen: wat er stond blijft zo, wat nieuw is krijgt de keuze vooraf", () => {
    const before = unusedCertificates(rows, NOW);
    // De gebruiker haalde het vinkje bij "oud" (2) weg en vinkte "nieuw" (3) aan.
    const choice = [4, 3];
    const after = unusedCertificates(
      [
        ...rows.filter((r) => r.id !== 4),
        cert(9, "vervallen-erbij", "2026-02-01 00:00:00"),
        cert(10, "geldig-erbij", "2027-06-01 00:00:00"),
      ],
      NOW,
    );
    expect(keepChoice(before, choice, after)).toEqual([9, 3]);
  });

  it("stuurt dezelfde aanvraag als Verwijderen op één certificaat", () => {
    expect(deleteBody(12)).toEqual({ action: "delete", npm_id: 12, data: {}, confirm_removals: false });
  });
});
