import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, canRetry } from "../api/client";
import { emptyDoc, type Note, type NoteDoc } from "./model";
import type { SaveResult } from "./store";
import { UnsavedNotes, retryLoop, type UnsavedIo } from "./unsaved";

const doc = (body: string): NoteDoc => emptyDoc("Title", "", body);
const offline = () => new TypeError("Failed to fetch");

/** A server with one note "a" that can be offline, or store a text and lose its answer. */
function server() {
  const state = { rev: 1, doc: doc("old"), mode: "ok" as "ok" | "offline" | "lost" | "refuse" | "missing", calls: 0 };
  const note = (): Note => ({ ...state.doc, id: "a", revision: state.rev, created_at: "", updated_at: "", deleted_at: null });
  let known = 1; // what this tab knows
  const io: UnsavedIo = {
    revision: (id) => (id === "a" ? known : undefined),
    seal: async (d) => btoa(JSON.stringify(d)),
    unseal: async (c) => JSON.parse(atob(c)) as NoteDoc,
    save: async (_id, d, base): Promise<SaveResult> => {
      state.calls++;
      if (state.mode === "offline") throw offline();
      if (state.mode === "refuse") throw new ApiError(422, "invalid_operation", "no");
      if (state.mode === "missing") throw new ApiError(404, "not_found", "gone");
      if ((base ?? known) !== state.rev) {
        known = state.rev;
        return { ok: false, current: note() };
      }
      state.rev++;
      state.doc = d;
      if (state.mode === "lost") throw offline();
      known = state.rev;
      return { ok: true, note: note() };
    },
  };
  return { state, io };
}

beforeEach(() => sessionStorage.clear());

describe("texts that are not on the server yet", () => {
  it("keeps the text of a note after a failed save, and saves it later", async () => {
    const { state, io } = server();
    const u = new UnsavedNotes(() => io);
    state.mode = "offline";
    await expect(u.save("a", doc("typed offline"))).rejects.toThrow();
    expect(u.get("a")).toMatchObject({ status: "failed", retry: true, doc: { body: "typed offline" } });
    state.mode = "ok";
    await u.save("a", u.waiting()[0].doc);
    expect(state.doc.body).toBe("typed offline");
    expect(u.list()).toEqual([]);
    expect(sessionStorage.length).toBe(0);
  });

  it("returns the text that is on its way, not the old one", async () => {
    const { io } = server();
    const u = new UnsavedNotes(() => io);
    const saving = u.save("a", doc("new"));
    expect(u.get("a")).toMatchObject({ status: "saving", doc: { body: "new" } });
    await saving;
    expect(u.get("a")).toBeUndefined();
  });

  it("asks when somebody else changed the note meanwhile", async () => {
    const { state, io } = server();
    const u = new UnsavedNotes(() => io);
    state.mode = "offline";
    await expect(u.save("a", doc("mine"))).rejects.toThrow();
    Object.assign(state, { mode: "ok", rev: 2, doc: doc("theirs") });
    expect(await u.save("a", doc("mine"))).toMatchObject({ ok: false, current: { body: "theirs" } });
    expect(u.get("a")).toMatchObject({ status: "conflict", doc: { body: "mine" }, theirs: { body: "theirs" } });
    expect(u.waiting()).toEqual([]);
    expect(state.doc.body).toBe("theirs");
  });

  it("does not see its own text as a change by somebody else when only the answer got lost", async () => {
    for (const next of ["first", "first and more"]) {
      const { state, io } = server();
      const u = new UnsavedNotes(() => io);
      state.mode = "lost";
      await expect(u.save("a", doc("first"))).rejects.toThrow();
      state.mode = "ok";
      expect((await u.save("a", doc(next))).ok).toBe(true);
      expect(state.doc.body).toBe(next);
      expect(u.list()).toEqual([]);
    }
  });

  it("keeps an encrypted copy that a new session of the tab finds back", async () => {
    const { state, io } = server();
    state.mode = "offline";
    await expect(new UnsavedNotes(() => io).save("a", doc("secret text"))).rejects.toThrow();
    expect(JSON.stringify({ ...sessionStorage })).not.toContain("secret text");

    const later = new UnsavedNotes(() => io);
    await later.restore();
    expect(later.waiting().map((x) => x.doc.body)).toEqual(["secret text"]);
    // Another account cannot open it and leaves it alone.
    const other = new UnsavedNotes(() => ({ ...io, unseal: async () => Promise.reject(new Error("key")) }));
    await other.restore();
    expect(other.list()).toEqual([]);
    expect(sessionStorage.length).toBe(1);
  });

  it("does not repeat a request the server refused, and marks a note that is gone", async () => {
    const { state, io } = server();
    const u = new UnsavedNotes(() => io);
    state.mode = "refuse";
    await expect(u.save("a", doc("x"))).rejects.toThrow();
    expect(u.get("a")?.status).toBe("failed");
    expect(u.waiting()).toEqual([]);
    state.mode = "missing";
    await expect(u.save("a", doc("x"))).rejects.toThrow();
    expect(u.get("a")?.status).toBe("gone");
  });

  it("knows which errors can pass", () => {
    expect([offline(), new ApiError(0, "", ""), new ApiError(502, "", ""), new ApiError(429, "", "")].every(canRetry)).toBe(true);
    expect([new ApiError(401, "", ""), new ApiError(413, "", "")].some(canRetry)).toBe(false);
  });
});

describe("trying again", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("waits longer each time, reacts to the connection and stops when nothing is left", async () => {
    let left = true;
    const attempt = vi.fn(async () => {
      throw offline();
    });
    const loop = retryLoop(() => left, attempt);
    loop.poke();
    loop.poke();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(attempt).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(attempt).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(attempt).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(0);
    expect(attempt).toHaveBeenCalledTimes(3);
    left = false;
    await vi.advanceTimersByTimeAsync(300_000);
    expect(attempt).toHaveBeenCalledTimes(3);
    left = true;
    loop.stop();
    loop.poke();
    window.dispatchEvent(new Event("online"));
    await vi.advanceTimersByTimeAsync(300_000);
    expect(attempt).toHaveBeenCalledTimes(3);
  });
});
