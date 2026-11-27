import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppEventBridge } from "./AppEventBridge";
import type { BatchedFileChangeEvent, VaultChangeBatchView } from "./types";

const platform = vi.hoisted(() => ({
  invoke: vi.fn(),
}));

let capturedListeners: Record<string, (payload: unknown) => void> = {};
vi.mock("@workspace/platform", () => ({
  listen: vi.fn((event: string, handler: (payload: unknown) => void) => {
    capturedListeners[event] = handler;
    return Promise.resolve(() => {});
  }),
  invoke: platform.invoke,
}));

const stores = vi.hoisted(() => ({
  applyTree: vi.fn(),
  applyTags: vi.fn(),
  applyLinks: vi.fn(),
  applyOutgoing: vi.fn(),
  applyAssets: vi.fn(),
  resetTree: vi.fn(),
  resetTags: vi.fn(),
  resetLinks: vi.fn(),
  resetOutgoing: vi.fn(),
  resetAssets: vi.fn(),
  resetIndexing: vi.fn(),
  loadTags: vi.fn(async () => {}),
  invalidateLinks: vi.fn(),
  invalidateOutgoing: vi.fn(),
  refreshVaultTree: vi.fn(async () => {}),
  refreshAssets: vi.fn(async () => {}),
  bumpVaultRevision: vi.fn(),
}));

vi.mock("@workspace/views", () => ({
  bumpVaultRevision: stores.bumpVaultRevision,
}));

vi.mock("../../features/vault", () => ({
  useIndexingStore: {
    getState: () => ({
      setProgress: vi.fn(),
      setComplete: vi.fn(),
      reset: stores.resetIndexing,
    }),
  },
  refreshVaultTree: stores.refreshVaultTree,
  useVaultTreeStore: {
    subscribe: vi.fn(() => () => {}),
    getState: () => ({
      applyVaultChanges: stores.applyTree,
      reset: stores.resetTree,
      openFolders: new Set(),
      treeNodes: [],
      sortOrder: "name-asc",
    }),
  },
}));

vi.mock("../../features/tags", () => ({
  useVaultTagsStore: {
    getState: () => ({
      apply: stores.applyTags,
      load: stores.loadTags,
      reset: stores.resetTags,
      loadRecords: vi.fn(async () => {}),
    }),
  },
}));

vi.mock("../../features/backlinks", () => ({
  useBacklinksStore: {
    getState: () => ({
      apply: stores.applyLinks,
      invalidateAll: stores.invalidateLinks,
      reset: stores.resetLinks,
    }),
  },
}));

vi.mock("../../features/outgoing-links", () => ({
  useOutgoingLinksStore: {
    getState: () => ({
      apply: stores.applyOutgoing,
      invalidateAll: stores.invalidateOutgoing,
      reset: stores.resetOutgoing,
    }),
  },
}));

vi.mock("../../features/assets", () => ({
  useAssetsStore: {
    getState: () => ({
      applyVaultChanges: stores.applyAssets,
      reset: stores.resetAssets,
    }),
  },
  refreshAssets: stores.refreshAssets,
}));

function makeChange(
  path: string,
  kind: "created" | "modified" | "metadata" | "removed",
  structural = false,
) {
  return {
    path,
    oldPath: null,
    kind,
    mtime: kind === "metadata" ? 123 : null,
    tagsChanged: false,
    linksChanged: false,
    assetsChanged: false,
    structural,
  };
}

function makeBatch(
  overrides: Partial<VaultChangeBatchView> = {},
): Record<string, unknown> {
  return {
    generation: 1,
    revision: 1,
    origin: "external",
    changes: [makeChange("notes/a.md", "modified")],
    truncated: false,
    needsTreeRefresh: false,
    needsLinkRefresh: false,
    needsAssetsRefresh: false,
    ...overrides,
  };
}

describe("AppEventBridge", () => {
  let bridge: AppEventBridge;

  beforeEach(() => {
    vi.clearAllMocks();
    capturedListeners = {};
    platform.invoke.mockResolvedValue({ generation: 1, revision: 1 });
    vi.useFakeTimers();
    bridge = new AppEventBridge();
    bridge.setSession("/my-vault");
  });

  afterEach(() => {
    bridge.destroy();
    vi.restoreAllMocks();
  });

  it("subscribes and receives synchronously emitted events", () => {
    const received: string[] = [];
    const unsubscribe = bridge.subscribe("app:focus", () => {
      received.push("focus");
    });

    bridge.emit("app:focus", undefined);
    expect(received).toEqual(["focus"]);

    unsubscribe();
    bridge.emit("app:focus", undefined);
    expect(received).toEqual(["focus"]);
  });

  it("fans an external batch out to every store before emitting files-changed", async () => {
    await bridge.init("/my-vault");

    let appliedWhenEmitted = -1;
    let batch: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:files-changed", (b) => {
      appliedWhenEmitted = stores.applyTree.mock.calls.length;
      batch = b;
    });

    capturedListeners["vault://batch-file-changed"](
      makeBatch({
        changes: [
          makeChange("notes/a.md", "created", true),
          makeChange("notes/b.md", "metadata"),
          makeChange("notes/c.md", "removed", true),
        ],
        needsLinkRefresh: true,
        needsAssetsRefresh: true,
      }),
    );

    expect(stores.applyTree).toHaveBeenCalledTimes(1);
    expect(stores.applyTags).toHaveBeenCalledTimes(1);
    expect(stores.applyLinks).toHaveBeenCalledTimes(1);
    expect(stores.applyOutgoing).toHaveBeenCalledTimes(1);
    expect(stores.applyAssets).toHaveBeenCalledTimes(1);
    expect(stores.applyTree).toHaveBeenCalledWith(
      expect.objectContaining({
        generation: 1,
        revision: 1,
        origin: "external",
        paths: new Set(["notes/a.md", "notes/b.md", "notes/c.md"]),
      }),
    );

    vi.advanceTimersByTime(20);

    expect(appliedWhenEmitted).toBe(1);
    expect(batch).not.toBeNull();
    expect(batch!.changes).toEqual([
      { path: "notes/a.md", kind: "created", needsTreeRefresh: true },
      { path: "notes/b.md", kind: "modified", needsTreeRefresh: false },
      { path: "notes/c.md", kind: "deleted", needsTreeRefresh: true },
    ]);
    expect(batch!.paths.has("notes/a.md")).toBe(true);
    expect(batch!.needsTreeRefresh).toBe(true);
    expect(batch!.needsLinkRefresh).toBe(true);
    expect(batch!.needsAssetsRefresh).toBe(true);
  });

  it("routes app-origin batches to vault:notes-changed and never files-changed", async () => {
    await bridge.init("/my-vault");
    let notes: VaultChangeBatchView | null = null;
    let files: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:notes-changed", (b) => {
      notes = b;
    });
    bridge.subscribe("vault:files-changed", (b) => {
      files = b;
    });

    capturedListeners["vault://batch-file-changed"](
      makeBatch({
        origin: "app",
        revision: 2,
        changes: [makeChange("notes/typed.md", "modified")],
      }),
    );

    expect(notes).not.toBeNull();
    expect(notes!.paths).toEqual(new Set(["notes/typed.md"]));
    expect(stores.applyTree).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(20);
    expect(files).toBeNull();
  });

  it("coalesces external created followed by modified into created", async () => {
    await bridge.init("/my-vault");
    let batch: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:files-changed", (b) => {
      batch = b;
    });

    capturedListeners["vault://batch-file-changed"](
      makeBatch({
        changes: [makeChange("notes/a.md", "created", true)],
      }),
    );
    capturedListeners["vault://batch-file-changed"](
      makeBatch({
        revision: 2,
        changes: [makeChange("notes/a.md", "modified")],
      }),
    );

    vi.advanceTimersByTime(20);

    expect(batch).not.toBeNull();
    expect(batch!.changes).toEqual([
      {
        path: "notes/a.md",
        kind: "created",
        needsTreeRefresh: true,
      },
    ]);
  });

  it("drops external files created and deleted within the same micro-batch", async () => {
    await bridge.init("/my-vault");
    let batch: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:files-changed", (b) => {
      batch = b;
    });

    capturedListeners["vault://batch-file-changed"](
      makeBatch({
        changes: [
          makeChange("notes/temp.md", "created", true),
          makeChange("notes/temp.md", "removed", true),
        ],
      }),
    );

    vi.advanceTimersByTime(20);
    expect(batch).toBeNull();
  });

  it("adopts a newer batch and ignores a late older one", async () => {
    await bridge.init("/my-vault");
    capturedListeners["vault::stage"]({ generation: 1, stage: "ready" });
    capturedListeners["vault://batch-file-changed"](
      makeBatch({ generation: 1, revision: 1 }),
    );

    capturedListeners["vault://batch-file-changed"](
      makeBatch({ generation: 2, revision: 1 }),
    );
    capturedListeners["vault://batch-file-changed"](
      makeBatch({ generation: 1, revision: 2 }),
    );

    expect(stores.applyTree).toHaveBeenCalledTimes(2);
    expect(stores.resetTags).toHaveBeenCalledTimes(2);
  });

  it("resets every store on a vault stage event", async () => {
    await bridge.init("/my-vault");
    const stages: unknown[] = [];
    bridge.subscribe("vault:stage", (payload) => {
      stages.push(payload);
    });

    capturedListeners["vault::stage"]({ generation: 1, stage: "ready" });

    expect(stores.resetTags).toHaveBeenCalledTimes(1);
    expect(stores.resetLinks).toHaveBeenCalledTimes(1);
    expect(stores.resetOutgoing).toHaveBeenCalledTimes(1);
    expect(stores.resetTree).toHaveBeenCalledTimes(1);
    expect(stores.resetAssets).toHaveBeenCalledTimes(1);
    expect(stores.resetIndexing).toHaveBeenCalledTimes(1);
    expect(stages).toHaveLength(1);
  });

  it("pulls the host revision on focus and revalidates only on a gap", async () => {
    await bridge.init("/my-vault");
    capturedListeners["vault://batch-file-changed"](
      makeBatch({ generation: 1, revision: 1 }),
    );

    platform.invoke.mockResolvedValue({ generation: 1, revision: 2 });
    bridge.emit("app:focus", undefined);
    await vi.advanceTimersByTimeAsync(0);

    expect(platform.invoke).toHaveBeenCalledWith("get_vault_revision");
    expect(stores.loadTags).toHaveBeenCalledTimes(1);
    expect(stores.invalidateLinks).toHaveBeenCalledTimes(1);
    expect(stores.invalidateOutgoing).toHaveBeenCalledTimes(1);
    expect(stores.refreshVaultTree).toHaveBeenCalledTimes(1);
    expect(stores.refreshAssets).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    platform.invoke.mockResolvedValue({ generation: 1, revision: 2 });
    bridge.emit("app:focus", undefined);
    await vi.advanceTimersByTimeAsync(0);

    expect(stores.loadTags).not.toHaveBeenCalled();
    expect(stores.invalidateLinks).not.toHaveBeenCalled();
  });

  it("emits a truncating flag-only batch on a dropped-event pull", async () => {
    await bridge.init("/my-vault");
    capturedListeners["vault://batch-file-changed"](
      makeBatch({ generation: 1, revision: 1 }),
    );
    const batches: BatchedFileChangeEvent[] = [];
    bridge.subscribe("vault:files-changed", (batch) => batches.push(batch));

    platform.invoke.mockResolvedValue({ generation: 1, revision: 2 });
    bridge.emit("app:focus", undefined);
    await vi.advanceTimersByTimeAsync(0);

    const flagBatch = batches.find((batch) => batch.changes.length === 0);
    expect(flagBatch?.truncated).toBe(true);
    expect(flagBatch?.needsLinkRefresh).toBe(true);
    expect(stores.bumpVaultRevision).toHaveBeenCalled();
  });

  it("emits a truncating flag-only batch when an external batch has no paths", async () => {
    await bridge.init("/my-vault");
    const batches: BatchedFileChangeEvent[] = [];
    bridge.subscribe("vault:files-changed", (batch) => batches.push(batch));

    capturedListeners["vault://batch-file-changed"](
      makeBatch({
        changes: [],
        truncated: true,
        needsLinkRefresh: true,
        needsAssetsRefresh: true,
      }),
    );

    const flagBatch = batches.find((batch) => batch.changes.length === 0);
    expect(flagBatch?.truncated).toBe(true);
    expect(flagBatch?.needsLinkRefresh).toBe(true);
  });

  it("pulls the host revision from the single visibility listener", async () => {
    await bridge.init("/my-vault");
    capturedListeners["vault://batch-file-changed"](
      makeBatch({ generation: 1, revision: 1 }),
    );
    const visibility = vi
      .spyOn(Document.prototype, "visibilityState", "get")
      .mockReturnValue("visible");
    platform.invoke.mockResolvedValue({ generation: 1, revision: 3 });

    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);

    expect(platform.invoke).toHaveBeenCalledWith("get_vault_revision");
    expect(stores.loadTags).toHaveBeenCalledTimes(1);

    // destroy() removes the listener — no further pulls.
    platform.invoke.mockClear();
    bridge.destroy();
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(platform.invoke).not.toHaveBeenCalled();
    visibility.mockRestore();
  });

  it("drops events from a different vault path when activeVaultPath is set", async () => {
    await bridge.init("/my-vault");
    let batch: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:files-changed", (b) => {
      batch = b;
    });

    bridge.queueFileChange({
      path: "/other-vault/notes/x.md",
      kind: "modified",
      needsTreeRefresh: false,
    });

    vi.advanceTimersByTime(20);
    expect(batch).toBeNull();
  });

  it("normalizes and isolates Windows paths", () => {
    bridge.setSession("C:/my-vault");
    let batch: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:files-changed", (b) => {
      batch = b;
    });

    bridge.queueFileChange({
      path: "C:\\other-vault\\notes\\x.md",
      kind: "modified",
      needsTreeRefresh: false,
    });
    bridge.queueFileChange({
      path: "C:\\my-vault\\notes\\win.md",
      kind: "modified",
      needsTreeRefresh: true,
    });

    vi.advanceTimersByTime(20);

    expect(batch).not.toBeNull();
    expect(batch!.changes).toEqual([
      {
        path: "notes/win.md",
        kind: "modified",
        needsTreeRefresh: true,
      },
    ]);
    expect(batch!.paths.has("notes/win.md")).toBe(true);
  });

  it("clears pending changes when session switches", async () => {
    await bridge.init("/my-vault");
    let batch: BatchedFileChangeEvent | null = null;
    bridge.subscribe("vault:files-changed", (b) => {
      batch = b;
    });

    bridge.queueFileChange({
      path: "/my-vault/notes/a.md",
      kind: "modified",
      needsTreeRefresh: false,
    });

    bridge.setSession("/new-vault");
    vi.advanceTimersByTime(20);

    expect(batch).toBeNull();
  });
});
