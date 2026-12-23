// Notes whose text is not on the server yet: being saved, failed (no connection) or changed elsewhere.
// The text of a note stays here until the server has it, also when you open another note, and is tried
// again by itself. A failed save also leaves an encrypted copy in this tab (sessionStorage), so it
// survives locking the vault, another page and a reload.

import { ApiError, canRetry } from "../api/client";
import { docOf, type Note, type NoteDoc } from "./model";
import type { SaveResult } from "./store";

const KEY = "vaultx.notes.unsaved";
const FIRST_RETRY_MS = 5_000;
const LAST_RETRY_MS = 60_000;

export type UnsavedStatus = "saving" | "failed" | "conflict" | "gone";

export interface Unsaved {
  id: string;
  doc: NoteDoc;
  status: UnsavedStatus;
  /** The revision this text was based on. */
  base: number | undefined;
  /** What an earlier attempt sent: the server may have stored it although no answer came back. */
  sent?: string;
  theirs?: Note;
  /** Another attempt can help (no connection, server busy); not when the server refused the text. */
  retry?: boolean;
}

export interface UnsavedIo {
  save: (id: string, doc: NoteDoc, baseRevision?: number) => Promise<SaveResult>;
  revision: (id: string) => number | undefined;
  seal: (doc: NoteDoc, id: string) => Promise<string>;
  unseal: (content: string, id: string) => Promise<NoteDoc>;
}

type Stored = Record<string, { content: string; base?: number }>;

function readStored(): Stored {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as Stored;
  } catch {
    return {};
  }
}

function writeStored(change: (all: Stored) => void): void {
  const all = readStored();
  change(all);
  try {
    if (Object.keys(all).length) sessionStorage.setItem(KEY, JSON.stringify(all));
    else sessionStorage.removeItem(KEY);
  } catch {
    /* no storage, or full: the text is still in memory */
  }
}

const text = (doc: NoteDoc) => JSON.stringify(docOf(doc));

export class UnsavedNotes {
  private entries = new Map<string, Unsaved>();

  constructor(
    private io: () => UnsavedIo,
    private changed: () => void = () => {},
  ) {}

  get(id: string): Unsaved | undefined {
    return this.entries.get(id);
  }

  list(): Unsaved[] {
    return [...this.entries.values()];
  }

  forget(id: string): void {
    this.entries.delete(id);
    writeStored((all) => delete all[id]);
    this.changed();
  }

  private set(entry: Unsaved): void {
    this.entries.set(entry.id, entry);
    this.changed();
  }

  /** Saves the note; throws when that fails. Until it works, `get` returns this text. */
  async save(id: string, doc: NoteDoc): Promise<SaveResult> {
    const io = this.io();
    const was = this.entries.get(id);
    const failed = was?.status === "failed" ? was : undefined;
    const base = failed?.base ?? io.revision(id);
    const entry: Unsaved = { id, doc, status: "saving", base, sent: failed?.sent };
    this.set(entry);
    const newest = () => this.entries.get(id) === entry;
    try {
      let res = await io.save(id, doc, failed?.base);
      if (!res.ok && entry.sent !== undefined && text(res.current) === entry.sent && entry.sent !== text(doc))
        res = await io.save(id, doc, res.current.revision);
      if (!res.ok && text(res.current) === text(doc)) res = { ok: true, note: res.current };
      if (newest()) {
        if (res.ok) this.forget(id);
        else {
          this.set({ ...entry, status: "conflict", theirs: res.current });
          await this.keep(id);
        }
      }
      return res;
    } catch (e) {
      if (newest()) {
        const gone = e instanceof ApiError && e.status === 404;
        this.set({ ...entry, status: gone ? "gone" : "failed", sent: text(doc), retry: canRetry(e) });
        await this.keep(id);
      }
      throw e;
    }
  }

  /** An encrypted copy in this tab. */
  private async keep(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) return;
    try {
      const content = await this.io().seal(entry.doc, id);
      if (this.entries.get(id) === entry) writeStored((all) => (all[id] = { content, base: entry.base }));
    } catch {
      /* the text is still in memory */
    }
  }

  /** After unlocking: what an earlier session of this tab could not save. */
  async restore(): Promise<void> {
    const io = this.io();
    for (const [id, s] of Object.entries(readStored())) {
      if (this.entries.has(id)) continue;
      try {
        const doc = await io.unseal(s.content, id);
        const known = io.revision(id) !== undefined;
        if (!this.entries.has(id)) this.set({ id, doc, status: known ? "failed" : "gone", base: s.base, retry: known });
      } catch {
        /* from another account or an older key: leave it */
      }
    }
  }

  waiting(): Unsaved[] {
    return this.list().filter((u) => u.status === "failed" && u.retry);
  }
}

/** Calls `attempt` for as long as `waiting` says so: with growing pauses, and at once when the connection returns. */
export function retryLoop(waiting: () => boolean, attempt: () => Promise<unknown>) {
  let delay = FIRST_RETRY_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let busy = false;
  let stopped = false;

  const plan = () => {
    clearTimeout(timer);
    timer = undefined;
    if (stopped || busy) return;
    if (!waiting()) {
      delay = FIRST_RETRY_MS;
      return;
    }
    timer = setTimeout(() => void go(), delay);
    delay = Math.min(delay * 2, LAST_RETRY_MS);
  };
  const go = async () => {
    if (busy || stopped || !waiting()) return;
    clearTimeout(timer);
    busy = true;
    try {
      await attempt();
    } catch {
      /* the next attempt follows */
    } finally {
      busy = false;
      timer = undefined;
      plan();
    }
  };
  const online = () => void go();
  window.addEventListener("online", online);
  return {
    /** Something changed: start waiting, unless that is already happening. */
    poke: () => {
      if (timer === undefined) plan();
    },
    now: go,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener("online", online);
    },
  };
}
