import { beforeEach, describe, expect, it } from "vitest";
import { readSort, saveSort, sortItems } from "./sortItems";

const item = (id: string, creationDate: string) => ({ id, creationDate });

describe("order of the vault list", () => {
  beforeEach(() => localStorage.clear());

  it("puts the newest item first and keeps the name order for the same moment", () => {
    const items = [
      item("a", "2026-01-01T10:00:00Z"),
      item("b", "2026-03-01T10:00:00Z"),
      item("c", "2026-03-01T10:00:00Z"),
      item("d", ""),
      item("e", "2026-12-01T10:00:00Z"),
    ];
    expect(sortItems(items, "added").map((i) => i.id)).toEqual(["e", "b", "c", "a", "d"]);
    expect(sortItems(items, "name").map((i) => i.id)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("remembers the choice and ignores anything else", () => {
    expect(readSort()).toBe("name");
    saveSort("added");
    expect(readSort()).toBe("added");
    localStorage.setItem("vaultx.vault.sort", "x");
    expect(readSort()).toBe("name");
  });
});
