import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppEventBridge } from "./AppEventBridge";
import type { VaultChange, VaultChangeKind } from "@workspace/platform";
import type { VaultChangeBatchView } from "./types";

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
  loadRecords: vi.fn(async () => {}),
  invalidateLinks: vi.fn(),
  invalidateOutgoing: vi.fn(),
  refreshVaultTree: vi.fn(async () => {}),
  refreshAssets: vi.fn(async () => {}),
  bumpRevision: vi.fn(),
  setProgress: vi.fn(),
  setComplete: vi.fn(),
}));

vi.mock("@workspace/views", () => ({
  bumpVaultRevision: stores.bumpRevision,
  subscribeVaultRevision: vi.fn(() => () => {}),
}));

vi.mock("../../features/vault", () => ({
  useIndexingStore: {
    getState: () => ({
      setProgress: stores.setProgress,
      setComplete: stores.setComplete,
      reset: stores.resetIndexing,
    }),
  },
  refreshVaultTree: stores.refreshVaultTree,
  useVaultTreeStore: {
    subscribe: vi.fn(() => () => {}),
    getState: () => ({
      applyVaultChanges: stores.applyTree,
      reset: stores.resetTree,
    }),
  },
}));

vi.mock("../../features/tags", () => ({
  useVaultTagsStore: {
    getState: () => ({
      apply: stores.applyTags,
      load: stores.loadTags,
      loadRecords: stores.loadRecords,
      reset: stores.resetTags,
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
  kind: VaultChangeKind = "modified",
): VaultChange {
  return {
    path,
    oldPath: null,
    kind,
    mtime: null,
    tagsChanged: false,
    linksChanged: true,
    assetsChanged: false,
    structural: false,
  };
}

function makeBatch(
  overrides: Partial<VaultChangeBatchView> = {},
): Record<string, unknown> {
  return {
    generation: 1,
    revision: 1,
    origin: "external",
    changes: [makeChange("notes/a.md")],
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

  it("applies an injected batch through every owner and emits one revisioned change", async () => {
    await bridge.init("/my-vault");
    let change: VaultChangeBatchView | null = null;
    bridge.subscribe("vault:changed", (batch) => {
      change = batch;
    });

    capturedListeners["vault://batch-file-changed"](
      makeBatch({
        changes: [makeChange("notes/a.md"), makeChange("notes/b.md")],
      }),
    );

    expect(stores.applyTree).toHaveBeenCalledTimes(1);
    expect(stores.applyTags).toHaveBeenCalledTimes(1);
    expect(stores.applyLinks).toHaveBeenCalledTimes(1);
    expect(stores.applyOutgoing).toHaveBeenCalledTimes(1);
    expect(stores.applyAssets).toHaveBeenCalledTimes(1);
    expect(stores.bumpRevision).toHaveBeenCalledTimes(1);
    expect(change).toEqual(
      expect.objectContaining({
        generation: 1,
        revision: 1,
        paths: new Set(["notes/a.md", "notes/b.md"]),
      }),
    );
  });

  it("delivers a link-only batch to every owner regardless of its origin", async () => {
    await bridge.init("/my-vault");

    capturedListeners["vault://batch-file-changed"](
      makeBatch({
        origin: "app",
        revision: 2,
        needsLinkRefresh: true,
      }),
    );

    expect(stores.applyTree).toHaveBeenCalledTimes(1);
    expect(stores.applyLinks).toHaveBeenCalledTimes(1);
    expect(stores.applyOutgoing).toHaveBeenCalledTimes(1);
    expect(stores.bumpRevision).toHaveBeenCalledTimes(1);
  });

  it("resets each owner once on a stage generation move and on a newer batch generation", async () => {
    await bridge.init("/my-vault");

    capturedListeners["vault::stage"]({ generation: 1, stage: "ready" });
    capturedListeners["vault://batch-file-changed"](
      makeBatch({ generation: 2, revision: 1 }),
    );
    capturedListeners["vault://batch-file-changed"](
      makeBatch({ generation: 1, revision: 2 }),
    );

    expect(stores.resetTree).toHaveBeenCalledTimes(2);
    expect(stores.resetTags).toHaveBeenCalledTimes(2);
    expect(stores.resetLinks).toHaveBeenCalledTimes(2);
    expect(stores.resetOutgoing).toHaveBeenCalledTimes(2);
    expect(stores.resetAssets).toHaveBeenCalledTimes(2);
    expect(stores.resetIndexing).toHaveBeenCalledTimes(2);
    expect(stores.applyTree).toHaveBeenCalledTimes(1);
  });

  it("revalidates each owner once on indexing completion", async () => {
    await bridge.init("/my-vault");

    capturedListeners["vault://indexing-complete"]({
      total: 1,
      duration_ms: 2,
    });

    expect(stores.loadTags).toHaveBeenCalledTimes(1);
    expect(stores.invalidateLinks).toHaveBeenCalledTimes(1);
    expect(stores.invalidateOutgoing).toHaveBeenCalledTimes(1);
    expect(stores.refreshVaultTree).toHaveBeenCalledTimes(1);
    expect(stores.refreshAssets).toHaveBeenCalledTimes(1);
    expect(stores.bumpRevision).toHaveBeenCalledTimes(1);
  });

  it("pulls the host revision on focus and revalidates only on a gap", async () => {
    await bridge.init("/my-vault");
    capturedListeners["vault://batch-file-changed"](makeBatch());

    platform.invoke.mockResolvedValue({ generation: 1, revision: 2 });
    bridge.emit("app:focus", undefined);
    await vi.waitFor(() => expect(stores.loadTags).toHaveBeenCalledTimes(1));

    expect(platform.invoke).toHaveBeenCalledWith("get_vault_revision");
    expect(stores.invalidateLinks).toHaveBeenCalledTimes(1);
    expect(stores.refreshVaultTree).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    platform.invoke.mockResolvedValue({ generation: 1, revision: 2 });
    bridge.emit("app:focus", undefined);
    await vi.waitFor(() => expect(platform.invoke).toHaveBeenCalledTimes(1));

    expect(stores.loadTags).not.toHaveBeenCalled();
    expect(stores.invalidateLinks).not.toHaveBeenCalled();
  });

  it("drops events from the single visibility listener after destroy", async () => {
    await bridge.init("/my-vault");
    const visibility = vi
      .spyOn(Document.prototype, "visibilityState", "get")
      .mockReturnValue("visible");
    platform.invoke.mockResolvedValue({ generation: 1, revision: 3 });

    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() => expect(platform.invoke).toHaveBeenCalledTimes(1));

    platform.invoke.mockClear();
    bridge.destroy();
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    expect(platform.invoke).not.toHaveBeenCalled();
    visibility.mockRestore();
  });

  it("resets every owner when the focus pull adopts a new generation", async () => {
    await bridge.init("/my-vault");
    platform.invoke.mockResolvedValue({ generation: 5, revision: 9 });

    bridge.emit("app:focus", undefined);
    await vi.waitFor(() => expect(stores.resetTree).toHaveBeenCalledTimes(1));

    capturedListeners["vault://batch-file-changed"](
      makeBatch({ generation: 4, revision: 10 }),
    );

    expect(stores.applyTree).not.toHaveBeenCalled();
    expect(stores.resetLinks).toHaveBeenCalledTimes(1);
  });
});
