import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatDate, formatDay } from "./format";
import { loadAll, setLocale } from "./i18n";

beforeAll(async () => {
  await loadAll();
});
afterAll(() => setLocale("nl"));

describe("datums in de taal van de gebruiker", () => {
  it("formatDay toont enkel de dag, formatDate ook het uur", () => {
    setLocale("nl");
    const at = "2019-03-01T10:00:00.000Z";
    expect(formatDay(at)).toMatch(/^1 mrt\.? 2019$/);
    expect(formatDay(Date.parse(at))).toBe(formatDay(at));
    expect(formatDate(at)).toContain(formatDay(at));
    expect(formatDate(at).length).toBeGreaterThan(formatDay(at).length);
    setLocale("en");
    expect(formatDay(at)).toBe("Mar 1, 2019");
  });

  it("geeft een streepje zonder datum", () => {
    expect(formatDay(null)).toBe("—");
    expect(formatDay(undefined)).toBe("—");
    expect(formatDay(0)).toBe("—");
    expect(formatDate("")).toBe("—");
  });
});
