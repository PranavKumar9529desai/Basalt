import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createBookmarkService,
  moveItemInTree,
  type BookmarkService,
} from "./bookmarkService";
import * as persistence from "./persistence";
import type { BookmarkItem } from "../types";

vi.mock("./persistence", () => ({
  loadBookmarksFromBackend: vi.fn(),
  saveBookmarksToBackend: vi.fn(),
}));

const { vaultPathRef } = vi.hoisted(() => ({
  vaultPathRef: { current: "/vault-a" as string | null },
}));

const file = (id: string, path: string, title?: string): BookmarkItem => ({
  id,
  type: "file",
  path,
  title,
  ctime: 1,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("bookmarkService", () => {
  let service: BookmarkService;

  beforeEach(() => {
    vi.clearAllMocks();
    vaultPathRef.current = "/vault-a";
    service = createBookmarkService({
      getVaultPath: () => vaultPathRef.current,
      getTransport: () => ({}) as never,
    });
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([]);
    vi.mocked(persistence.saveBookmarksToBackend).mockResolvedValue(undefined);
  });

  afterEach(() => {
    service.dispose();
  });

  it("publishes loaded items to subscribers and the snapshot", async () => {
    const items = [file("f1", "notes/a.md")];
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue(items);
    const seen: BookmarkItem[][] = [];
    const off = service.subscribe((next) => seen.push(next));

    const loaded = await service.load();

    expect(loaded).toEqual(items);
    expect(service.getSnapshot()).toEqual(items);
    expect(seen).toContainEqual(items);
    expect(service.isPathBookmarked("notes/a.md")).toBe(true);
    off();
  });

  it("adds a bookmark by pulling fresh items and saving the result", async () => {
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("f1", "notes/a.md"),
    ]);

    await service.addBookmark({ type: "file", path: "notes/b.md", title: "B" });

    const saved = vi.mocked(persistence.saveBookmarksToBackend).mock
      .calls[0]?.[0];
    expect(saved).toHaveLength(2);
    expect(saved?.[1]).toMatchObject({ type: "file", path: "notes/b.md" });
    expect(service.getSnapshot()).toEqual(saved);
  });

  it("creates a group inside the pulled tree and returns its id", async () => {
    const groupId = await service.createGroup("Work");
    const saved = vi.mocked(persistence.saveBookmarksToBackend).mock
      .calls[0]?.[0];
    expect(saved).toHaveLength(1);
    expect(saved?.[0]).toMatchObject({
      id: groupId,
      type: "group",
      title: "Work",
      items: [],
    });
  });

  it("renames and toggles against the pulled tree", async () => {
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("f1", "notes/a.md", "Old"),
    ]);

    await service.renameBookmark("f1", "New");
    expect(
      vi.mocked(persistence.saveBookmarksToBackend).mock.calls[0]?.[0]?.[0]
        ?.title,
    ).toBe("New");

    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("f1", "notes/a.md", "New"),
    ]);
    await service.toggleBookmarkPath("notes/a.md", "file");
    const lastSave = vi.mocked(persistence.saveBookmarksToBackend).mock
      .calls.at(-1)?.[0];
    expect(lastSave).toEqual([]);
    expect(service.isPathBookmarked("notes/a.md")).toBe(false);
  });

  it("discards a load that settles after a vault reset", async () => {
    const pending = deferred<BookmarkItem[]>();
    vi.mocked(persistence.loadBookmarksFromBackend).mockReturnValue(
      pending.promise,
    );

    const pull = service.load();
    service.reset();
    pending.resolve([file("old", "old-vault.md")]);
    await pull;

    expect(service.getSnapshot()).toEqual([]);
  });

  it("aborts the save when the vault changes during a mutation load", async () => {
    const pending = deferred<BookmarkItem[]>();
    vi.mocked(persistence.loadBookmarksFromBackend).mockReturnValue(
      pending.promise,
    );

    const mutation = service.addBookmark({ type: "file", path: "notes/x.md" });
    vaultPathRef.current = "/vault-b";
    pending.resolve([file("seed", "seed.md")]);
    await mutation;

    expect(persistence.saveBookmarksToBackend).not.toHaveBeenCalled();
    expect(service.getSnapshot()).toEqual([]);
  });

  it("returns a stable empty snapshot on vault mismatch (no useSyncExternalStore loop)", async () => {
    vi.mocked(persistence.loadBookmarksFromBackend).mockResolvedValue([
      file("f1", "notes/a.md"),
    ]);
    await service.load();
    vaultPathRef.current = "/vault-b";
    const first = service.getSnapshot();
    expect(first).toEqual([]);
    expect(service.getSnapshot()).toBe(first);
  });

  it("keeps the previous snapshot when a pull fails", async () => {
    vi.mocked(persistence.loadBookmarksFromBackend)
      .mockResolvedValueOnce([file("f1", "notes/a.md")])
      .mockRejectedValueOnce(new Error("offline"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    await service.load();
    const loaded = await service.load();

    expect(loaded).toEqual([file("f1", "notes/a.md")]);
    expect(service.getSnapshot()).toEqual([file("f1", "notes/a.md")]);
  });
});

function fileItem(id: string, path: string, title?: string): BookmarkItem {
  return { id, type: "file", path, title, ctime: 1 };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe("BookmarkService vault-scoped instance", () => {
  function makeHarness(initialVaultPath: string | null = "/vault-a") {
    let vaultPath = initialVaultPath;
    let backend: BookmarkItem[] = [];
    let idSeq = 0;
    const loads: string[] = [];
    const saves: BookmarkItem[][] = [];
    let loadImpl: () => Promise<BookmarkItem[]> = async () => clone(backend);
    let saveImpl: (items: BookmarkItem[]) => Promise<void> = async (items) => {
      backend = clone(items);
    };
    const service = createBookmarkService({
      getVaultPath: () => vaultPath,
      getTransport: () => ({}) as never,
      load: async () => {
        loads.push(vaultPath ?? "<none>");
        return loadImpl();
      },
      save: async (items) => {
        saves.push(clone(items));
        await saveImpl(items);
      },
      now: () => 100,
      nextId: (type) => `${type}-${++idSeq}`,
    });
    return {
      service,
      loads,
      saves,
      setVaultPath: (next: string | null) => {
        vaultPath = next;
      },
      setBackend: (items: BookmarkItem[]) => {
        backend = clone(items);
      },
      setLoadImpl: (impl: () => Promise<BookmarkItem[]>) => {
        loadImpl = impl;
      },
      setSaveImpl: (impl: (items: BookmarkItem[]) => Promise<void>) => {
        saveImpl = impl;
      },
    };
  }

  it("keeps snapshots and listeners isolated per vault-scoped instance", async () => {
    const a = makeHarness("/vault-a");
    const b = makeHarness("/vault-b");
    a.setBackend([fileItem("a1", "a.md")]);
    b.setBackend([fileItem("b1", "b.md")]);
    const seenA: BookmarkItem[][] = [];
    const seenB: BookmarkItem[][] = [];
    a.service.subscribe((items) => seenA.push(items));
    b.service.subscribe((items) => seenB.push(items));

    await a.service.load();
    await b.service.load();
    expect(a.service.getSnapshot()).toEqual([fileItem("a1", "a.md")]);
    expect(b.service.getSnapshot()).toEqual([fileItem("b1", "b.md")]);
    expect(seenA.at(-1)).toEqual(a.service.getSnapshot());
    expect(seenB.at(-1)).toEqual(b.service.getSnapshot());

    a.service.reset();
    expect(a.service.getSnapshot()).toEqual([]);
    expect(b.service.getSnapshot()).toEqual([fileItem("b1", "b.md")]);

    a.service.dispose();
    await a.service.load();
    expect(seenA.at(-1)).toEqual([]);
    expect(a.service.getSnapshot()).toEqual([]);
  });

  it("applies group create/rename/delete in queue order", async () => {
    const h = makeHarness();
    const createWork = h.service.createGroup("Work");
    const nested = h.service.createGroup("Nested", "group-1");
    const rename = h.service.renameBookmark("group-1", "Projects");
    const removeNested = h.service.removeBookmark("group-2");

    const workId = await createWork;
    expect(workId).toBe("group-1");
    await nested;
    await rename;
    await removeNested;

    expect(h.saves).toHaveLength(4);
    expect(h.saves[0]).toMatchObject([
      { id: "group-1", type: "group", title: "Work", items: [] },
    ]);
    expect(h.saves[1]).toMatchObject([
      {
        id: "group-1",
        title: "Work",
        items: [{ id: "group-2", type: "group", title: "Nested", items: [] }],
      },
    ]);
    expect(h.saves[2]).toMatchObject([
      {
        id: "group-1",
        title: "Projects",
        items: [{ id: "group-2", title: "Nested" }],
      },
    ]);
    expect(h.saves[3]).toEqual([
      { id: "group-1", type: "group", title: "Projects", ctime: 100, items: [] },
    ]);
    expect(h.service.getSnapshot()).toEqual(h.saves[3]);
  });

  it("publishes optimistically and rolls back when save fails", async () => {
    const h = makeHarness();
    h.setBackend([fileItem("f1", "notes/a.md", "A")]);
    await h.service.load();

    let releaseSave!: () => void;
    const savePending = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    h.setSaveImpl(async () => {
      await savePending;
      throw new Error("disk full");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const mutation = h.service.addBookmark({
      type: "file",
      path: "notes/b.md",
      title: "B",
    });
    await vi.waitFor(() => {
      expect(h.saves).toHaveLength(1);
    });
    expect(h.service.getSnapshot()).toHaveLength(2);
    expect(h.service.getSnapshot()[1]).toMatchObject({
      path: "notes/b.md",
      title: "B",
    });
    releaseSave();
    await mutation;
    expect(h.service.getSnapshot()).toEqual([
      fileItem("f1", "notes/a.md", "A"),
    ]);
  });

  it("skips save on load error when no snapshot is loaded yet", async () => {
    const h = makeHarness();
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.setLoadImpl(async () => {
      throw new Error("offline");
    });
    await expect(h.service.load()).resolves.toEqual([]);
    await h.service.addBookmark({ type: "file", path: "notes/b.md" });
    expect(h.saves).toHaveLength(0);
    expect(h.service.getSnapshot()).toEqual([]);
  });

  it("keeps the previous snapshot on load errors and skips save", async () => {
    const h = makeHarness();
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.setBackend([fileItem("f1", "notes/a.md", "A")]);
    await h.service.load();

    h.setLoadImpl(async () => {
      throw new Error("offline");
    });
    await expect(h.service.load()).resolves.toEqual([
      fileItem("f1", "notes/a.md", "A"),
    ]);
    await h.service.addBookmark({ type: "file", path: "notes/b.md" });
    expect(h.saves).toHaveLength(0);
    expect(h.service.getSnapshot()).toEqual([
      fileItem("f1", "notes/a.md", "A"),
    ]);
  });

  it("deletes a loaded group without re-running backend load (preserves legacy ids)", async () => {
    const h = makeHarness();
    h.setBackend([
      { id: "ephemeral-group-id", type: "group", title: "New Group", ctime: 100, items: [] },
    ]);
    await h.service.load();

    // Simulate a backend whose next load would assign a completely different id.
    h.setBackend([
      { id: "regenerated-different-id", type: "group", title: "New Group", ctime: 100, items: [] },
    ]);

    await h.service.removeBookmark("ephemeral-group-id");
    expect(h.loads).toHaveLength(1);
    expect(h.saves).toEqual([[]]);
    expect(h.service.getSnapshot()).toEqual([]);
  });

  it("fences stale loads and mutations across reset and vault changes", async () => {
    const h = makeHarness("/vault-a");
    const pendingLoad = deferred<BookmarkItem[]>();
    h.setLoadImpl(() => pendingLoad.promise);
    const load = h.service.load();
    h.setVaultPath("/vault-b");
    pendingLoad.resolve([fileItem("old", "old.md")]);
    await load;
    expect(h.service.getSnapshot()).toEqual([]);
    expect(h.service.getSnapshot()).toBe(h.service.getSnapshot());

    // A reset during an in-flight save discards the stale publish/rollback.
    const resetHarness = makeHarness("/vault-a");
    resetHarness.setBackend([fileItem("f1", "notes/a.md", "A")]);
    await resetHarness.service.load();
    let finishSave!: () => void;
    const saveGate = new Promise<void>((resolve) => {
      finishSave = resolve;
    });
    resetHarness.setSaveImpl(async () => {
      await saveGate;
      throw new Error("stale failure");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const mutation = resetHarness.service.addBookmark({
      type: "file",
      path: "notes/b.md",
    });
    await vi.waitFor(() => {
      expect(resetHarness.saves).toHaveLength(1);
    });
    resetHarness.service.reset();
    finishSave();
    await mutation;
    expect(resetHarness.service.getSnapshot()).toEqual([]);
  });

  it("reorders items, moves into/out of groups, and rejects group cycles", () => {
    const tree: BookmarkItem[] = [
      fileItem("f1", "a.md", "A"),
      fileItem("f2", "b.md", "B"),
      {
        id: "g1",
        type: "group",
        title: "Work",
        ctime: 1,
        items: [
          { id: "g2", type: "group", title: "Sub", ctime: 2, items: [] },
        ],
      },
    ];

    // Reorder f1 after f2 within root.
    const reordered = moveItemInTree(tree, "f1", null, 2);
    expect(reordered.map((n) => n.id)).toEqual(["f2", "f1", "g1"]);

    // Move f1 inside empty nested group g2.
    const nested = moveItemInTree(reordered, "f1", "g2", 0);
    expect(nested.map((n) => n.id)).toEqual(["f2", "g1"]);
    const g1 = nested[1];
    expect(g1?.type === "group" && g1.items[0]?.type === "group" ? g1.items[0].items.map((n) => n.id) : []).toEqual(["f1"]);

    // Move f1 back to root at index 0.
    const unnested = moveItemInTree(nested, "f1", null, 0);
    expect(unnested.map((n) => n.id)).toEqual(["f1", "f2", "g1"]);

    // Reject dropping g1 into itself or its descendant g2.
    expect(moveItemInTree(tree, "g1", "g1", 0)).toBe(tree);
    expect(moveItemInTree(tree, "g1", "g2", 0)).toBe(tree);
  });
});
