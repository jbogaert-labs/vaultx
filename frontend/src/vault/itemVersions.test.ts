import { describe, expect, it } from "vitest";
import { newOrgKey } from "./crypto";
import { emptyItem, encryptCipher, decryptCipher, type ItemView, type RawCipher } from "./items";
import { changes, readVersions, restoreBody, restoredView } from "./itemVersions";

function login(extra: Partial<ItemView["login"]> = {}, rest: Partial<ItemView> = {}): ItemView {
  const v = emptyItem(1, "folder-now");
  return { ...v, id: "c1", name: "Grafana", favorite: true, login: { ...v.login, username: "admin", password: "new", totp: "NEW", ...extra }, ...rest };
}

const server = (body: Record<string, unknown>, revisionDate: string) =>
  ({ ...body, id: "c1", revisionDate, creationDate: "2026-01-01T00:00:00Z", deletedDate: null }) as unknown as RawCipher;

describe("earlier versions", () => {
  it("names what changed, not the values", () => {
    const old = login({ totp: "OLD", uris: [{ uri: "", match: null }] });
    expect(changes(old, login())).toEqual(["totp"]);
    expect(changes(login(), login({}, { notes: "x", reprompt: true }))).toEqual(["notes", "reprompt"]);
    expect(changes(login(), login())).toEqual([]);
  });

  it("restores the content and leaves folder, favorite and collections as they are", () => {
    const now = login({}, { collectionIds: ["k1"], passwordHistory: [{ password: "p0", lastUsedDate: "2026-01-01" }] });
    const old = login({ password: "old", totp: "OLD" }, { name: "Old name", folderId: "gone", favorite: false });
    const out = restoredView(old, now);
    expect(out).toMatchObject({ name: "Old name", folderId: "folder-now", favorite: true, collectionIds: ["k1"] });
    expect(out.login).toMatchObject({ password: "old", totp: "OLD" });
    expect(out.passwordHistory.map((h) => h.password)).toEqual(["new", "p0"]);
  });

  it("decrypts here, and sends a version back encrypted with the current revision", async () => {
    const { key } = await newOrgKey();
    const oldRaw = server(await encryptCipher(login({ totp: "OLD" }), key), "2026-02-01T00:00:00Z");
    const item = await decryptCipher(server(await encryptCipher(login(), key), "2026-03-01T00:00:00Z"), key);
    const row = { id: 7, replacedDate: "2026-03-01T00:00:00Z", reason: "update", replacedBy: "web", cipher: oldRaw };
    const [version] = await readVersions([row], item, key);
    expect(version.view.login.totp).toBe("OLD");
    expect(version.changed).toEqual(["totp"]);
    const body = await restoreBody(version.view, item, key);
    expect(JSON.stringify(body)).not.toContain("OLD");
    expect(body.lastKnownRevisionDate).toBe("2026-03-01T00:00:00Z");
    const back = await decryptCipher(server(body, "2026-04-01T00:00:00Z"), key);
    expect(back.login.totp).toBe("OLD");
  });
});
