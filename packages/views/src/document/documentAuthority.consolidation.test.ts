import { afterEach, describe, expect, it, vi } from "vitest";
import { DocumentAuthority } from "./authority";
import { DocumentConflictError, type DocumentLeaseState, type DocumentRev, type LeafAdapter } from "./types";

interface MockLeaf {
  doc: string;
  states: DocumentLeaseState[];
  conflicts: Array<"modified" | "deleted" | null>;
  load: ReturnType<typeof vi.fn<() => Promise<{ doc: string; rev: DocumentRev }>>>;
  persist: ReturnType<
    typeof vi.fn<(doc: string, cas: { expected: DocumentRev; force: boolean }) => Promise<DocumentRev>>
  >;
  apply: ReturnType<typeof vi.fn<(doc: string, rev: DocumentRev) => boolean>>;
  adapter: LeafAdapter<string>;
}

function createMockLeaf(initialDoc: string, initialRev: DocumentRev = "r1"): MockLeaf {
  const leaf: MockLeaf = {
    doc: initialDoc,
    states: [],
    conflicts: [],
    load: vi.fn(async () => ({ doc: leaf.doc, rev: initialRev })),
    persist: vi.fn(async () => "r2"),
    apply: vi.fn((doc: string) => {
      leaf.doc = doc;
      return true;
    }),
    adapter: null as unknown as LeafAdapter<string>,
  };
  leaf.adapter = {
    serialize: () => leaf.doc,
    load: leaf.load,
    persist: leaf.persist,
    fingerprint: (doc) => `${doc.length}:${doc}`,
    apply: leaf.apply,
    onStateChange: (state) => leaf.states.push(state),
    onConflict: (state) => leaf.conflicts.push(state),
  };
  return leaf;
}

describe("DocumentAuthority consolidation", () => {
  const authorities: DocumentAuthority[] = [];

  function makeAuthority(): DocumentAuthority {
    const auth = new DocumentAuthority();
    authorities.push(auth);
    return auth;
  }

  afterEach(() => {
    while (authorities.length > 0) {
      authorities.pop()?.dispose();
    }
    vi.useRealTimers();
  });

  it("shares baseline and dirty state across cloned leaves on one path", async () => {
    const auth = makeAuthority();
    const leafA = createMockLeaf("v1", "r1");
    const leafB = createMockLeaf("v1", "r0");

    const leaseA = auth.acquire("note.md", "leaf-a", leafA.adapter, {
      doc: "v1",
      rev: "r1",
    });
    const leaseB = auth.acquire("note.md", "leaf-b", leafB.adapter, {
      doc: "stale-v0",
      rev: "r0",
    });

    // Second acquire inherits the first lease's baseline revision.
    expect(leaseB.revision()).toBe("r1");
    expect(auth.size).toBe(1);

    leafA.doc = "v2";
    leaseA.mutated();
    expect(leaseA.state()).toBe("dirty");
    expect(leaseB.state()).toBe("clean");

    await leaseA.flush();
    expect(leafA.persist).toHaveBeenCalledTimes(1);
    expect(leafA.persist).toHaveBeenCalledWith("v2", {
      expected: "r1",
      force: false,
    });
    expect(leaseA.revision()).toBe("r2");
    expect(leaseB.revision()).toBe("r2");
    expect(leafB.doc).toBe("v2");
    expect(leaseA.state()).toBe("clean");
    expect(leaseB.state()).toBe("clean");

    await leaseA.release();
    expect(auth.has("note.md")).toBe(true);
    await leaseB.release();
    expect(auth.has("note.md")).toBe(false);
  });

  it("handles conflict resolution with keep-mine", async () => {
    const auth = makeAuthority();
    const leaf = createMockLeaf("mine", "r1");
    leaf.persist.mockRejectedValueOnce(new DocumentConflictError("conflict"));
    leaf.persist.mockResolvedValueOnce("r3");

    const lease = auth.acquire("conflict.md", "leaf-1", leaf.adapter, {
      doc: "base",
      rev: "r1",
    });
    lease.mutated();
    await expect(lease.flush()).rejects.toThrow();

    expect(lease.state()).toBe("conflict");
    expect(leaf.conflicts.at(-1)).toBe("modified");

    await lease.resolveKeepMine();
    expect(leaf.persist).toHaveBeenLastCalledWith("mine", {
      expected: "r1",
      force: true,
    });
    expect(lease.state()).toBe("clean");
    expect(lease.revision()).toBe("r3");
    expect(leaf.conflicts.at(-1)).toBeNull();
  });

  it("handles conflict resolution with reload", async () => {
    const auth = makeAuthority();
    const leaf = createMockLeaf("mine", "r1");
    leaf.persist.mockRejectedValueOnce(new DocumentConflictError("conflict"));
    leaf.load.mockResolvedValueOnce({ doc: "disk-v2", rev: "r2" });

    const lease = auth.acquire("conflict.md", "leaf-1", leaf.adapter, {
      doc: "base",
      rev: "r1",
    });
    lease.mutated();
    await expect(lease.flush()).rejects.toThrow();
    expect(lease.state()).toBe("conflict");

    await lease.resolveReload();
    expect(leaf.apply).toHaveBeenCalledWith("disk-v2", "r2");
    expect(leaf.doc).toBe("disk-v2");
    expect(lease.revision()).toBe("r2");
    expect(lease.state()).toBe("clean");
    expect(leaf.conflicts.at(-1)).toBeNull();
  });

  it("handles external modified and deleted notifications", async () => {
    const auth = makeAuthority();
    const leaf = createMockLeaf("v1", "r1");
    leaf.load.mockResolvedValueOnce({ doc: "external-v2", rev: "r2" });

    const lease = auth.acquire("ext.md", "leaf-1", leaf.adapter, {
      doc: "v1",
      rev: "r1",
    });

    // Clean document reloads on external modification.
    auth.notifyExternal({
      changes: [{ path: "ext.md", kind: "modified" }],
      paths: [],
      truncated: false,
    });
    await vi.waitFor(() => {
      expect(leaf.load).toHaveBeenCalled();
    });
    expect(leaf.doc).toBe("external-v2");

    // Dirty document enters deleted state on external delete.
    leaf.doc = "unsaved-edit";
    lease.mutated();
    auth.notifyExternal({
      changes: [{ path: "ext.md", kind: "deleted" }],
      paths: [],
      truncated: false,
    });
    expect(lease.state()).toBe("deleted");
    expect(leaf.conflicts.at(-1)).toBe("deleted");
  });

  it("transfers baseline, dirty, and conflict state across rekey (rename)", async () => {
    const auth = makeAuthority();
    const leaf = createMockLeaf("renamed-edit", "r1");

    const lease = auth.acquire("old.md", "leaf-1", leaf.adapter, {
      doc: "orig",
      rev: "r1",
    });
    lease.mutated();
    expect(lease.state()).toBe("dirty");

    auth.rekey("old.md", "new.md");
    expect(auth.has("old.md")).toBe(false);
    expect(auth.has("new.md")).toBe(true);
    expect(lease.path).toBe("new.md");
    expect(lease.state()).toBe("dirty");

    await lease.flush();
    expect(leaf.persist).toHaveBeenCalledWith("renamed-edit", {
      expected: "r1",
      force: false,
    });
    expect(lease.state()).toBe("clean");
  });

  it("retains dirty edits when a save fails", async () => {
    const auth = makeAuthority();
    const leaf = createMockLeaf("important", "r1");
    leaf.persist.mockRejectedValueOnce(new Error("disk full"));

    const lease = auth.acquire("fail.md", "leaf-1", leaf.adapter, {
      doc: "orig",
      rev: "r1",
    });
    lease.mutated();
    await expect(lease.flush()).rejects.toThrow("disk full");

    expect(lease.state()).toBe("dirty");
    expect(leaf.doc).toBe("important");
    expect(lease.revision()).toBe("r1");
  });

  it("flushes all dirty paths in flushAll and reports failures without blocking others", async () => {
    const auth = makeAuthority();
    const good = createMockLeaf("good-edit", "r1");
    const bad = createMockLeaf("bad-edit", "r1");
    bad.persist.mockRejectedValueOnce(new Error("io error"));

    const leaseGood = auth.acquire("good.md", "leaf-g", good.adapter, {
      doc: "good-orig",
      rev: "r1",
    });
    const leaseBad = auth.acquire("bad.md", "leaf-b", bad.adapter, {
      doc: "bad-orig",
      rev: "r1",
    });

    leaseGood.mutated();
    leaseBad.mutated();

    const stillDirty = await auth.flushAll();
    expect(good.persist).toHaveBeenCalledTimes(1);
    expect(bad.persist).toHaveBeenCalledTimes(1);
    expect(stillDirty).toEqual(["bad.md"]);
    expect(leaseGood.state()).toBe("clean");
    expect(leaseBad.state()).toBe("dirty");
  });
});
