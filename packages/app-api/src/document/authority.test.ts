import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentAuthority } from "./authority";
import { savedTextFingerprint } from "./fingerprint";
import {
  DocumentConflictError,
  isDocumentConflictError,
  type DocumentRev,
  type LeafAdapter,
  type LeafPersistCas,
} from "./types";

interface Doc {
  text: string;
}

function fingerprint(doc: Doc): string {
  return JSON.stringify(doc);
}

/**
 * Fake leaf adapter: a live in-memory doc, a fake disk it can read with a
 * revision, and a persist that enforces the CAS the authority derived.
 */
class FakeAdapter implements LeafAdapter<Doc> {
  doc: Doc;
  disk: Doc;
  diskRev: DocumentRev;
  nextRev = 2;
  loads = 0;
  applies: Array<{ doc: Doc; rev: DocumentRev }> = [];
  conflicts: Array<"modified" | "deleted" | null> = [];
  states: string[] = [];
  persists: Array<{ doc: Doc; cas: LeafPersistCas }> = [];
  failLoad = false;
  loadGate: Promise<void> | null = null;
  applyRefuses = false;
  applyAsync = false;
  persistError: unknown = null;
  persistGate: Promise<void> | null = null;
  onPersist: (() => void) | null = null;

  constructor(
    doc: Doc = { text: "v1" },
    rev: DocumentRev = "r1",
    disk: Doc = { text: "v1" },
  ) {
    this.doc = doc;
    this.disk = disk;
    this.diskRev = rev;
  }

  serialize = (): Doc => this.doc;
  fingerprint = fingerprint;
  load = async (): Promise<{ doc: Doc; rev: DocumentRev }> => {
    this.loads += 1;
    if (this.failLoad) throw new Error("read failed");
    // Snapshot at read time: a gated read returns the bytes it saw, even if
    // a save rewrites the fake disk before the gate resolves.
    const snapshot = { doc: this.disk, rev: this.diskRev };
    if (this.loadGate) await this.loadGate;
    return snapshot;
  };
  persist = async (doc: Doc, cas: LeafPersistCas): Promise<string> => {
    this.persists.push({ doc, cas });
    if (this.persistGate) await this.persistGate;
    if (this.persistError) throw this.persistError;
    if (!cas.force && cas.expected !== this.diskRev) {
      throw Object.assign(new Error("stale write"), { code: "conflict" });
    }
    this.disk = doc;
    this.diskRev = `r${this.nextRev++}`;
    this.onPersist?.();
    return this.diskRev as string;
  };
  apply = (doc: Doc, rev: DocumentRev): boolean | Promise<boolean> => {
    this.applies.push({ doc, rev });
    if (!this.applyAsync) return this.commitApply(doc, rev);
    return Promise.resolve().then(() => this.commitApply(doc, rev));
  };
  private commitApply(doc: Doc, rev: DocumentRev): boolean {
    if (this.applyRefuses) return false;
    this.doc = doc;
    this.disk = doc;
    this.diskRev = rev;
    return true;
  }
  onConflict = (state: "modified" | "deleted" | null): void => {
    this.conflicts.push(state);
  };
  onStateChange = (state: string): void => {
    this.states.push(state);
  };
}

const PATH = "notes/a.md";

/** Saved-text document adapter used for canonical baseline query tests. */
class TextAdapter implements LeafAdapter<string> {
  doc: string;
  disk: string;
  diskRev: DocumentRev;
  nextRev = 2;
  /** When set, persist rewrites the sent bytes (save-time linting). */
  written: string | null = null;
  saves: Array<{ doc: string; cas: LeafPersistCas }> = [];
  savedSettlements: Array<{ doc: string; rev: DocumentRev }> = [];
  applyGate: Promise<void> | null = null;

  constructor(doc = "v1", rev: DocumentRev = "r1", disk = doc) {
    this.doc = doc;
    this.disk = disk;
    this.diskRev = rev;
  }

  serialize = (): string => this.doc;
  fingerprint = savedTextFingerprint;
  load = async (): Promise<{ doc: string; rev: DocumentRev }> => ({
    doc: this.disk,
    rev: this.diskRev,
  });
  persist = async (doc: string, cas: LeafPersistCas): Promise<{ rev: DocumentRev; written: string }> => {
    this.saves.push({ doc, cas });
    if (!cas.force && cas.expected !== this.diskRev) {
      throw Object.assign(new Error("stale write"), { code: "conflict" });
    }
    const written = this.written ?? doc;
    this.disk = written;
    this.diskRev = `r${this.nextRev++}`;
    return { rev: this.diskRev, written };
  };
  apply = async (doc: string, rev: DocumentRev): Promise<boolean> => {
    if (this.applyGate) await this.applyGate;
    this.doc = doc;
    this.disk = doc;
    this.diskRev = rev;
    return true;
  };
  onSaved = (doc: string, rev: DocumentRev): void => {
    this.doc = doc;
    this.savedSettlements.push({ doc, rev });
  };
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

function batch(path: string, kind: "modified" | "deleted" = "modified") {
  return {
    paths: new Set([path]),
    changes: [{ path, kind, needsTreeRefresh: false }],
    needsTreeRefresh: false,
  } as const;
}

describe("DocumentAuthority", () => {
  const authorities: DocumentAuthority[] = [];

  function makeAuthority(): DocumentAuthority {
    const authority = new DocumentAuthority();
    authorities.push(authority);
    return authority;
  }

  afterEach(() => {
    for (const authority of authorities) authority.dispose();
    authorities.length = 0;
    vi.restoreAllMocks();
  });

  it("shares one baseline across two leases of one path", () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const b = new FakeAdapter({ text: "stale" }, "r-stale");
    const leaseA = authority.acquire(PATH, "leaf-a", a, { doc: a.doc, rev: "r1" });
    const leaseB = authority.acquire(PATH, "leaf-b", b, {
      doc: b.doc,
      rev: "r-stale",
    });

    expect(authority.size).toBe(1);
    expect(leaseA.revision()).toBe("r1");
    // A misreading second leaf cannot reset the path's CAS expectation.
    expect(leaseB.revision()).toBe("r1");
  });

  it("reloads every clean lease from ONE probe read on external change", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const b = new FakeAdapter({ text: "v1" }, "r1");
    authority.acquire(PATH, "leaf-a", a, { doc: a.doc, rev: "r1" });
    authority.acquire(PATH, "leaf-b", b, { doc: b.doc, rev: "r1" });

    a.disk = { text: "v2" };
    a.diskRev = "r2";
    b.disk = { text: "v2" };
    b.diskRev = "r2";
    authority.notifyExternal(batch(PATH));
    await settle();

    expect(a.loads).toBe(1);
    expect(b.loads).toBe(0);
    expect(a.applies).toEqual([{ doc: { text: "v2" }, rev: "r2" }]);
    expect(b.applies).toEqual([{ doc: { text: "v2" }, rev: "r2" }]);
    expect(a.doc).toEqual({ text: "v2" });
    expect(b.doc).toEqual({ text: "v2" });
  });

  it("discards a probe read that lost the race to a save", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    const gate = deferred();
    a.loadGate = gate.promise;

    // The external event starts the probe; its read snapshots pre-save disk.
    authority.notifyExternal(batch(PATH));
    await settle();
    expect(a.loads).toBe(1);

    // The user's save lands while the probe is still awaiting its read.
    a.doc = { text: "v2" };
    lease.mutated();
    await lease.flush();
    expect(lease.revision()).toBe("r2");

    gate.resolve();
    await settle();

    // The stale bytes are discarded and the saved baseline survives.
    expect(a.applies).toEqual([]);
    expect(a.doc).toEqual({ text: "v2" });
    expect(lease.revision()).toBe("r2");
    expect(a.loads).toBe(2);
  });

  it("broadcasts a sibling conflict before reloading any clean sibling", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const b = new FakeAdapter({ text: "v1" }, "r1");
    const c = new FakeAdapter({ text: "v1" }, "r1");
    const leaseA = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    authority.acquire(PATH, "leaf-b", b, { doc: b.doc, rev: "r1" });
    const leaseC = authority.acquire(PATH, "leaf-c", c, {
      doc: c.doc,
      rev: "r1",
    });
    leaseC.mutated();

    await leaseA.flush();

    // b is clean and would have been reloaded first; the dirty sibling
    // surfaces the conflict before anyone receives bytes.
    expect(b.applies).toEqual([]);
    expect(b.conflicts).toEqual(["modified"]);
  });

  it("suppresses an own-save echo: same revision/fingerprint applies nothing", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    authority.acquire(PATH, "leaf-a", a, { doc: a.doc, rev: "r1" });
    a.doc = { text: "mine" };
    const lease = authority.acquire(PATH, "leaf-b", a, {
      doc: a.doc,
      rev: "r1",
    });
    lease.mutated();
    await lease.flush();
    expect(a.persists).toHaveLength(1);
    expect(a.persists[0]!.cas).toEqual({ expected: "r1", force: false });
    const appliesAfterSave = a.applies.length;

    authority.notifyExternal(batch(PATH));
    await settle();

    expect(a.loads).toBe(1);
    expect(a.applies).toHaveLength(appliesAfterSave);
    expect(lease.state()).toBe("clean");
  });

  it("broadcasts a dirty conflict to every lease before any read", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const b = new FakeAdapter({ text: "v1" }, "r1");
    const leaseA = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    authority.acquire(PATH, "leaf-b", b, { doc: b.doc, rev: "r1" });
    leaseA.mutated();

    a.disk = { text: "external" };
    a.diskRev = "rX";
    authority.notifyExternal(batch(PATH));
    await settle();

    expect(a.loads).toBe(0);
    expect(a.conflicts).toEqual(["modified"]);
    expect(b.conflicts).toEqual(["modified"]);
    await expect(leaseA.flush()).rejects.toBeInstanceOf(DocumentConflictError);
    expect(a.persists).toHaveLength(0);
  });

  it("never lets a leaf express a blind save: expected rev is derived inside", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    lease.mutated();
    await lease.flush();
    expect(a.persists[0]!.cas.expected).toBe("r1");
    // Saves chain the returned revision as the next expectation.
    a.doc = { text: "v2" };
    lease.mutated();
    await lease.flush();
    expect(a.persists[1]!.cas.expected).toBe("r2");
  });

  it("treats a null baseline as expected-absent, never as a skipped check", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "" }, null);
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: null,
    });
    a.disk = { text: "appeared" };
    a.diskRev = "rX";
    a.doc = { text: "mine" };
    lease.mutated();
    await expect(lease.flush()).rejects.toBeInstanceOf(DocumentConflictError);
    expect(a.persists[0]!.cas.expected).toBeNull();
    expect(a.disk).toEqual({ text: "appeared" });
  });

  it("keeps one in-flight save per path and re-dirties edits that land during it", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    let releaseGate: () => void = () => {};
    a.persistGate = new Promise((resolve) => {
      releaseGate = resolve;
    });
    a.doc = { text: "v2" };
    lease.mutated();
    const first = lease.flush();
    await settle();
    expect(a.persists).toHaveLength(1);

    a.doc = { text: "v3" };
    lease.mutated();
    const second = lease.flush();
    await settle();
    // Joined the in-flight write instead of starting a second one.
    expect(a.persists).toHaveLength(1);

    releaseGate();
    await first;
    await second;
    expect(a.persists).toHaveLength(2);
    expect(a.persists[1]!.cas.expected).toBe("r2");
    expect(a.persists[1]!.doc).toEqual({ text: "v3" });
  });

  it("adopts a save into a clean sibling so release never writes stale bytes", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const b = new FakeAdapter({ text: "v1" }, "r1");
    const leaseA = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    const leaseB = authority.acquire(PATH, "leaf-b", b, {
      doc: b.doc,
      rev: "r1",
    });

    a.doc = { text: "a-edit" };
    leaseA.mutated();
    await leaseA.flush();

    // The clean sibling now holds the written document at the new revision.
    expect(b.doc).toEqual({ text: "a-edit" });
    expect(b.applies).toEqual([{ doc: { text: "a-edit" }, rev: "r2" }]);

    await leaseB.release();
    expect(b.persists).toHaveLength(0);
    expect(leaseB.state()).toBe("clean");
  });

  it("conflicts a sibling with real edits instead of letting it overwrite a save", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const b = new FakeAdapter({ text: "v1" }, "r1");
    const leaseA = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    const leaseB = authority.acquire(PATH, "leaf-b", b, {
      doc: b.doc,
      rev: "r1",
    });

    b.doc = { text: "b-edit" };
    leaseB.mutated();
    a.doc = { text: "a-edit" };
    leaseA.mutated();
    await leaseA.flush();

    expect(leaseB.state()).toBe("conflict");
    await expect(leaseB.flush()).rejects.toBeInstanceOf(DocumentConflictError);
    // The stale-but-edited sibling does not write over the save.
    expect(b.persists).toHaveLength(0);
    expect(b.doc).toEqual({ text: "b-edit" });
  });

  it("adopts a save into a dirty sibling that carries the same edit", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const b = new FakeAdapter({ text: "v1" }, "r1");
    const leaseA = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    const leaseB = authority.acquire(PATH, "leaf-b", b, {
      doc: b.doc,
      rev: "r1",
    });

    // A split pane received the same broadcast edit: both leases are dirty
    // over identical bytes, so A's save has no reason to conflict B.
    a.doc = { text: "shared" };
    leaseA.mutated();
    b.doc = { text: "shared" };
    leaseB.mutated();
    await leaseA.flush();

    expect(leaseB.state()).toBe("clean");
    expect(b.doc).toEqual({ text: "shared" });
  });

  it("does not adopt an off-baseline sibling on a forced keep-mine save", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const b = new FakeAdapter({ text: "v1" }, "r1");
    const leaseA = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    const leaseB = authority.acquire(PATH, "leaf-b", b, {
      doc: b.doc,
      rev: "r1",
    });

    a.doc = { text: "mine" };
    leaseA.mutated();
    b.doc = { text: "mine" };
    leaseB.mutated();
    await leaseA.resolveKeepMine();

    // A forced resolution overrides the disk on purpose: the sibling keeps its
    // conflict until it reloads, even though its bytes match the save.
    expect(leaseB.state()).toBe("conflict");
  });

  it("rebases a clean sibling before later edits so its save keeps the earlier one", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const b = new FakeAdapter({ text: "v1" }, "r1");
    const leaseA = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    const leaseB = authority.acquire(PATH, "leaf-b", b, {
      doc: b.doc,
      rev: "r1",
    });

    a.doc = { text: "a-edit" };
    leaseA.mutated();
    await leaseA.flush();

    // The user now edits the sibling: the edit is based on A's saved bytes.
    b.doc = { text: `${b.doc.text}+b-edit` };
    leaseB.mutated();
    await leaseB.flush();

    expect(b.persists).toHaveLength(1);
    expect(b.persists[0]!.doc).toEqual({ text: "a-edit+b-edit" });
    expect(b.persists[0]!.cas.expected).toBe("r2");
  });

  it("defers an external event during a save to the settle recheck", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    let releaseGate: () => void = () => {};
    a.persistGate = new Promise((resolve) => {
      releaseGate = resolve;
    });
    a.doc = { text: "mine" };
    lease.mutated();
    const saving = lease.flush();
    await settle();

    authority.notifyExternal(batch(PATH));
    // A real external writer lands after our write, before the settle.
    a.onPersist = () => {
      a.disk = { text: "external-after" };
      a.diskRev = "rX";
    };
    releaseGate();
    await saving;
    await settle();

    expect(a.applies).toEqual([{ doc: { text: "external-after" }, rev: "rX" }]);
    expect(lease.state()).toBe("clean");
  });

  it("fails closed on reload: a failed read applies nothing and keeps the conflict", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    a.doc = { text: "mine" };
    lease.mutated();
    a.disk = { text: "external" };
    a.diskRev = "rX";
    authority.notifyExternal(batch(PATH));
    await settle();
    expect(lease.state()).toBe("conflict");

    a.failLoad = true;
    await lease.resolveReload();
    expect(lease.state()).toBe("conflict");
    expect(a.applies).toHaveLength(0);
    expect(a.conflicts).toEqual(["modified"]);

    a.failLoad = false;
    await lease.resolveReload();
    expect(lease.state()).toBe("clean");
    expect(a.applies).toEqual([{ doc: { text: "external" }, rev: "rX" }]);
    expect(a.conflicts).toEqual(["modified", null]);
  });

  it("ignores a reload that lost the race to a concurrent edit", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    a.doc = { text: "mine" };
    lease.mutated();
    a.disk = { text: "external" };
    a.diskRev = "rX";
    authority.notifyExternal(batch(PATH));
    await settle();
    expect(lease.state()).toBe("conflict");

    const gate = deferred();
    a.loadGate = gate.promise;
    const reloading = lease.resolveReload();
    await settle();
    expect(a.loads).toBe(1);

    // The user keeps editing while the reload read is still in flight.
    a.doc = { text: "newer edit" };
    lease.mutated();
    gate.resolve();
    await reloading;

    // Stale disk bytes are not applied over the newer edit; conflict stays.
    expect(lease.state()).toBe("conflict");
    expect(lease.revision()).toBe("r1");
    expect(a.doc).toEqual({ text: "newer edit" });
    expect(a.applies).toHaveLength(0);
  });

  it("ignores an in-flight save settlement after the path is discarded", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    const gate = deferred();
    a.persistGate = gate.promise;
    a.doc = { text: "doomed" };
    lease.mutated();
    const saving = lease.flush();
    await settle();
    expect(a.persists).toHaveLength(1);

    expect(authority.discardPath(PATH)).toBe(1);
    a.states.length = 0;
    a.conflicts.length = 0;
    gate.resolve();
    await saving;

    expect(lease.revision()).toBe("r1");
    expect(lease.state()).toBe("clean");
    expect(a.states).toEqual([]);
    expect(a.conflicts).toEqual([]);
  });

  it("ignores an in-flight save settlement after the path is merged", async () => {
    const authority = makeAuthority();
    const s = new FakeAdapter({ text: "v1" }, "r1");
    const t = new FakeAdapter({ text: "v1" }, "r1");
    authority.acquire("notes/b.md", "leaf-b", t, {
      doc: t.doc,
      rev: "r1",
    });
    const source = authority.acquire(PATH, "leaf-a", s, {
      doc: s.doc,
      rev: "r1",
    });
    const gate = deferred();
    s.persistGate = gate.promise;
    s.doc = { text: "edited" };
    source.mutated();
    const saving = source.flush();
    await settle();
    expect(s.persists).toHaveLength(1);

    authority.rekey(PATH, "notes/b.md");
    s.states.length = 0;
    s.conflicts.length = 0;
    t.states.length = 0;
    t.conflicts.length = 0;
    gate.resolve();
    await saving;

    // The stale source path settles nothing into the merged target baseline.
    expect(source.path).toBe("notes/b.md");
    expect(source.revision()).toBe("r1");
    expect(source.state()).toBe("dirty");
    expect(s.states).toEqual([]);
    expect(s.conflicts).toEqual([]);
    expect(t.states).toEqual([]);
    expect(t.conflicts).toEqual([]);
  });

  it("keeps the conflict when the leaf refuses the reloaded disk bytes", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    a.doc = { text: "mine" };
    lease.mutated();
    a.disk = { text: "external" };
    a.diskRev = "rX";
    authority.notifyExternal(batch(PATH));
    await settle();
    expect(lease.state()).toBe("conflict");

    a.applyRefuses = true;
    await lease.resolveReload();
    expect(lease.state()).toBe("conflict");
    // The baseline did not advance to bytes the leaf refused.
    expect(lease.revision()).toBe("r1");
  });

  it("normalizes a coded persist failure into the conflict contract", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    a.doc = { text: "mine" };
    lease.mutated();
    a.persistError = Object.assign(new Error("stale write"), {
      code: "conflict",
    });

    await expect(lease.flush()).rejects.toBeInstanceOf(DocumentConflictError);
    expect(lease.state()).toBe("conflict");
  });

  it("recognizes coded conflict envelopes only, never message text", () => {
    expect(isDocumentConflictError(new DocumentConflictError())).toBe(true);
    expect(isDocumentConflictError({ code: "conflict" })).toBe(true);
    expect(
      isDocumentConflictError({ failure: { code: "conflict", message: "x" } }),
    ).toBe(true);
    expect(
      isDocumentConflictError({
        failure: { message: "Error: CONFLICT: note changed on disk" },
      }),
    ).toBe(false);
    expect(isDocumentConflictError(new Error("CONFLICT: stale"))).toBe(false);
  });

  it("keep-mine force-saves over a conflict and clears it", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    a.doc = { text: "mine" };
    lease.mutated();
    a.disk = { text: "external" };
    a.diskRev = "rX";
    authority.notifyExternal(batch(PATH));
    await settle();
    expect(lease.state()).toBe("conflict");

    await lease.resolveKeepMine();
    expect(a.persists[0]!.cas).toEqual({ expected: "r1", force: true });
    expect(lease.state()).toBe("clean");
    expect(a.disk).toEqual({ text: "mine" });
  });

  it("surfaces a deletion as the deleted state and recreates on keep-mine", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    a.doc = { text: "mine" };
    lease.mutated();
    authority.notifyExternal(batch(PATH, "deleted"));
    await settle();

    expect(lease.state()).toBe("deleted");
    expect(a.conflicts).toEqual(["deleted"]);
    await lease.resolveKeepMine();
    expect(a.persists[0]!.cas.force).toBe(true);
    expect(lease.state()).toBe("clean");
  });

  it("flushes a dirty lease on release under CAS and unregisters it", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    a.doc = { text: "keep me" };
    lease.mutated();
    await lease.release();
    expect(a.persists).toHaveLength(1);
    expect(a.persists[0]!.cas).toEqual({ expected: "r1", force: false });
    expect(authority.size).toBe(0);
  });

  it("does not write a conflicted document on release", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    a.doc = { text: "mine" };
    lease.mutated();
    a.disk = { text: "external" };
    a.diskRev = "rX";
    authority.notifyExternal(batch(PATH));
    await settle();
    await lease.release();
    expect(a.persists).toHaveLength(0);
  });

  it("rekeys a path so baseline, dirty and conflict follow a rename", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    a.doc = { text: "mine" };
    lease.mutated();

    authority.rekey(PATH, "notes/renamed.md");
    expect(authority.has(PATH)).toBe(false);
    expect(authority.has("notes/renamed.md")).toBe(true);
    expect(lease.path).toBe("notes/renamed.md");
    expect(lease.revision()).toBe("r1");
    expect(lease.state()).toBe("dirty");

    await lease.flush();
    expect(a.persists[0]!.cas.expected).toBe("r1");
  });

  it("discards a path without writing even if it was dirty", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    a.doc = { text: "doomed" };
    lease.mutated();
    expect(authority.discardPath(PATH)).toBe(1);
    await lease.release();
    expect(a.persists).toHaveLength(0);
    expect(lease.state()).toBe("clean");
  });

  it("keeps a refusing sibling dirty and the conflict open on reload", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const b = new FakeAdapter({ text: "v1" }, "r1");
    const leaseA = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    authority.acquire(PATH, "leaf-b", b, { doc: b.doc, rev: "r1" });
    a.doc = { text: "mine" };
    leaseA.mutated();
    a.disk = { text: "external" };
    a.diskRev = "rX";
    b.disk = { text: "external" };
    b.diskRev = "rX";
    authority.notifyExternal(batch(PATH));
    await settle();
    expect(leaseA.state()).toBe("conflict");

    b.applyAsync = true;
    b.applyRefuses = true;
    await leaseA.resolveReload();
    // A sibling refusal is not a clean reload.
    expect(leaseA.state()).toBe("conflict");
    expect(leaseA.revision()).toBe("r1");

    b.applyRefuses = false;
    await leaseA.resolveReload();
    expect(leaseA.state()).toBe("clean");
    expect(leaseA.revision()).toBe("rX");
  });

  it("conflicts a sibling whose async apply refuses adopted bytes", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const b = new FakeAdapter({ text: "v1" }, "r1");
    const leaseA = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    const leaseB = authority.acquire(PATH, "leaf-b", b, {
      doc: b.doc,
      rev: "r1",
    });
    b.applyAsync = true;
    b.applyRefuses = true;

    a.doc = { text: "a-edit" };
    leaseA.mutated();
    await leaseA.flush();

    expect(b.applies).toEqual([{ doc: { text: "a-edit" }, rev: "r2" }]);
    expect(leaseB.state()).toBe("conflict");
    expect(b.doc).toEqual({ text: "v1" });
  });

  it("conflicts a lease that refuses the probed disk bytes", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const b = new FakeAdapter({ text: "v1" }, "r1");
    authority.acquire(PATH, "leaf-a", a, { doc: a.doc, rev: "r1" });
    const leaseB = authority.acquire(PATH, "leaf-b", b, {
      doc: b.doc,
      rev: "r1",
    });
    a.disk = { text: "v2" };
    a.diskRev = "r2";
    b.disk = { text: "v2" };
    b.diskRev = "r2";
    b.applyAsync = true;
    b.applyRefuses = true;

    authority.notifyExternal(batch(PATH));
    await settle();

    expect(b.applies).toEqual([{ doc: { text: "v2" }, rev: "r2" }]);
    expect(leaseB.state()).toBe("conflict");
    expect(leaseB.revision()).toBe("r1");
  });

  it("does not unregister a lease reacquired under the same leaf id", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter({ text: "v1" }, "r1");
    const lease = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    let releaseGate: () => void = () => {};
    a.persistGate = new Promise((resolve) => {
      releaseGate = resolve;
    });
    a.doc = { text: "dirty" };
    lease.mutated();
    const releasing = lease.release();
    await settle();

    const reacquired = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    releaseGate();
    await releasing;

    expect(authority.has(PATH)).toBe(true);
    expect(authority.size).toBe(1);
    expect(reacquired.revision()).toBe("r2");
  });

  it("re-arms autosave for dirty leases merged into an existing path", async () => {
    const authority = makeAuthority();
    const t = new FakeAdapter({ text: "v1" }, "r1");
    const s = new FakeAdapter({ text: "v1" }, "r1");
    authority.acquire("notes/b.md", "leaf-b", t, {
      doc: t.doc,
      rev: "r1",
    }, { debounceMs: 5 });
    const source = authority.acquire(PATH, "leaf-a", s, {
      doc: s.doc,
      rev: "r1",
    }, { debounceMs: 5 });
    s.doc = { text: "edited" };
    source.mutated();

    authority.rekey(PATH, "notes/b.md");
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(s.persists).toHaveLength(1);
    expect(s.persists[0]!.doc).toEqual({ text: "edited" });
  });

  it("routes a merged conflict through the target's onConflict", async () => {
    const authority = makeAuthority();
    const t = new FakeAdapter({ text: "v1" }, "r1");
    const s = new FakeAdapter({ text: "v1" }, "r1");
    authority.acquire("notes/b.md", "leaf-b", t, { doc: t.doc, rev: "r1" });
    const source = authority.acquire(PATH, "leaf-a", s, {
      doc: s.doc,
      rev: "r1",
    });
    s.doc = { text: "mine" };
    source.mutated();
    s.disk = { text: "external" };
    s.diskRev = "rX";
    authority.notifyExternal(batch(PATH));
    await settle();
    expect(source.state()).toBe("conflict");

    authority.rekey(PATH, "notes/b.md");

    expect(t.conflicts).toEqual(["modified"]);
  });

  it("open() creates no lease when the load fails", async () => {
    const authority = makeAuthority();
    const a = new FakeAdapter();
    a.failLoad = true;
    await expect(authority.open(PATH, "leaf-a", a)).rejects.toThrow(
      "read failed",
    );
    expect(authority.size).toBe(0);
    expect(authority.has(PATH)).toBe(false);
  });

  it("subscribes once for many external-source attachments", () => {
    const authority = makeAuthority();
    let subscriptions = 0;
    let unsubscribes = 0;
    const subscribe = () => {
      subscriptions += 1;
      return () => {
        unsubscribes += 1;
      };
    };
    const first = authority.attachExternalSource(subscribe);
    const second = authority.attachExternalSource(subscribe);
    expect(subscriptions).toBe(1);
    first.dispose();
    expect(unsubscribes).toBe(0);
    second.dispose();
    expect(unsubscribes).toBe(1);
  });

  it("exposes the canonical saved-text baseline through the lease and authority", () => {
    const authority = makeAuthority();
    const adapter = new TextAdapter("hello", "r1");
    const fingerprint = savedTextFingerprint("hello");
    const lease = authority.acquire(PATH, "leaf-a", adapter, {
      doc: adapter.doc,
      rev: "r1",
      fingerprint,
    });
    const doc = {
      length: 5,
      sliceString: (from: number, to?: number) => "hello".slice(from, to),
      toString: () => "hello",
    };

    expect(lease.getSavedFingerprint()).toBe(fingerprint);
    expect(lease.getSavedLength()).toBe(5);
    expect(lease.matchesSavedText("hello")).toBe(true);
    expect(lease.matchesSavedText("hellx")).toBe(false);
    expect(lease.matchesSavedText("hello ")).toBe(false);
    expect(lease.matchesSavedDoc(doc)).toBe(true);

    expect(authority.getSavedFingerprint(PATH)).toBe(fingerprint);
    expect(authority.getSavedLength(PATH)).toBe(5);
    expect(authority.matchesSavedText(PATH, "hello")).toBe(true);
    expect(authority.matchesSavedText(PATH, "hellx")).toBe(false);
    expect(authority.matchesSavedDoc(PATH, doc)).toBe(true);

    // Same length, changed outside every sample window: only the full hash rejects.
    const saved = "a".repeat(1000);
    const edited = `${"a".repeat(100)}b${"a".repeat(899)}`;
    const savedAuthority = makeAuthority();
    const savedAdapter = new TextAdapter(saved, "r1");
    const savedLease = savedAuthority.acquire(PATH, "leaf-a", savedAdapter, {
      doc: savedAdapter.doc,
      rev: "r1",
    });
    const editedDoc = {
      length: edited.length,
      sliceString: (from: number, to?: number) => edited.slice(from, to),
      toString: () => edited,
    };
    expect(savedLease.matchesSavedDoc(editedDoc)).toBe(false);

    expect(authority.getSavedFingerprint("missing.md")).toBeUndefined();
    expect(authority.getSavedLength("missing.md")).toBeUndefined();
    expect(authority.matchesSavedText("missing.md", "hello")).toBe(false);
  });

  it("rejects a saved-doc match on length or sample without materializing the doc", () => {
    const authority = makeAuthority();
    const adapter = new TextAdapter("hello", "r1");
    const lease = authority.acquire(PATH, "leaf-a", adapter, {
      doc: adapter.doc,
      rev: "r1",
    });

    const lengthMismatch = {
      length: 999,
      sliceString: vi.fn(() => {
        throw new Error("sliceString must not run on a length mismatch");
      }),
      toString: vi.fn(() => {
        throw new Error("toString must not run on a length mismatch");
      }),
    };
    expect(lease.matchesSavedDoc(lengthMismatch)).toBe(false);
    expect(lengthMismatch.sliceString).not.toHaveBeenCalled();
    expect(lengthMismatch.toString).not.toHaveBeenCalled();

    const text = "xello";
    const sampleMismatch = {
      length: text.length,
      sliceString: vi.fn((from: number, to?: number) => text.slice(from, to)),
      toString: vi.fn(() => {
        throw new Error("toString must not run on a sample mismatch");
      }),
    };
    expect(lease.matchesSavedDoc(sampleMismatch)).toBe(false);
    expect(sampleMismatch.sliceString).toHaveBeenCalled();
    expect(sampleMismatch.toString).not.toHaveBeenCalled();
  });

  it("consumes a backend-provided fingerprint from open and external reload", async () => {
    const authority = makeAuthority();
    const adapter = new TextAdapter("v1", "r1");
    adapter.load = async () => ({
      doc: adapter.disk,
      rev: adapter.diskRev,
      fingerprint: adapter.disk === "v1" ? "1:rust-v1:rust-v1" : "2:rust-v2:rust-v2",
    });
    const lease = await authority.open(PATH, "leaf-a", adapter);
    expect(lease.getSavedFingerprint()).toBe("1:rust-v1:rust-v1");

    adapter.disk = "v2";
    adapter.diskRev = "r2";
    authority.notifyExternal(batch(PATH));
    await settle();

    expect(lease.getSavedFingerprint()).toBe("2:rust-v2:rust-v2");
    expect(adapter.doc).toBe("v2");

    lease.rebase("v3", "r3", "3:rust-v3:rust-v3");
    expect(lease.getSavedFingerprint()).toBe("3:rust-v3:rust-v3");
    expect(authority.getSavedFingerprint(PATH)).toBe("3:rust-v3:rust-v3");
  });

  it("settles a save once with lint-rewritten bytes and advances the baseline fingerprint from them", async () => {
    const authority = makeAuthority();
    const a = new TextAdapter("v1", "r1");
    const b = new TextAdapter("v1", "r1");
    a.written = "v1";
    const leaseA = authority.acquire(PATH, "leaf-a", a, {
      doc: a.doc,
      rev: "r1",
    });
    authority.acquire(PATH, "leaf-b", b, {
      doc: b.doc,
      rev: "r1",
    });

    a.doc = "v1  ";
    leaseA.mutated();
    await leaseA.flush();

    expect(a.saves.map((save) => save.doc)).toEqual(["v1  "]);
    expect(a.savedSettlements).toEqual([{ doc: "v1", rev: "r2" }]);
    expect(b.savedSettlements).toEqual([{ doc: "v1", rev: "r2" }]);
    expect(b.doc).toBe("v1");
    expect(leaseA.getSavedFingerprint()).toBe(savedTextFingerprint("v1"));
    expect(leaseA.matchesSavedText("v1")).toBe(true);
    expect(leaseA.matchesSavedText("v1  ")).toBe(false);
    expect(leaseA.state()).toBe("clean");

    // Rename/move carries the canonical baseline fingerprint with the path.
    authority.rekey(PATH, "notes/renamed.md");
    expect(leaseA.getSavedFingerprint()).toBe(savedTextFingerprint("v1"));
    expect(authority.matchesSavedText("notes/renamed.md", "v1")).toBe(true);
    expect(authority.getSavedFingerprint(PATH)).toBeUndefined();
  });
});
