import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppEventBridge } from "./AppEventBridge";
import type { VaultChange, VaultChangeKind } from "@workspace/platform";
import type { FakePlatform } from "@workspace/platform/test-utils";
import type { VaultChangeBatchView } from "./types";

const platformHost = vi.hoisted(
  () => ({ platform: null as FakePlatform | null }),
);

vi.mock("@workspace/platform", async (importOriginal) => {
  const original = await importOriginal<typeof import("@workspace/platform")>();
  const { createFakePlatform } = await import("@workspace/platform/test-utils");
  const platform = createFakePlatform();
  platformHost.platform = platform;
  return {
    ...original,
    listen: platform.listen,
    queries: platform.queries,
  };
});

function fakePlatform(): FakePlatform {
  if (!platformHost.platform) throw new Error("fake platform not installed");
  return platformHost.platform;
}

const stores = vi.hoisted(() => {
  const makeStore = () => {
    const state = {
      appliedBatches: [] as unknown[],
      resets: 0,
      invalidations: 0,
      loads: 0,
      loadRecordCalls: 0,
    };
    return {
      state,
      applyVaultChanges: (batch: unknown) => {
        state.appliedBatches.push(batch);
      },
      apply: (batch: unknown) => {
        state.appliedBatches.push(batch);
      },
      reset: () => {
        state.resets += 1;
      },
      invalidateAll: () => {
        state.invalidations += 1;
      },
      load: async () => {
        state.loads += 1;
      },
      loadRecords: async () => {
        state.loadRecordCalls += 1;
      },
    };
  };
  const counters = {
    refreshVaultTree: 0,
    refreshAssets: 0,
    bumpRevision: 0,
    indexingResets: 0,
    progress: [] as unknown[],
    completions: 0,
  };
  const tree = makeStore();
  const tags = makeStore();
  const links = makeStore();
  const outgoing = makeStore();
  const assets = makeStore();
  return {
    tree,
    tags,
    links,
    outgoing,
    assets,
    counters,
    refreshVaultTree: async () => {
      counters.refreshVaultTree += 1;
    },
    refreshAssets: async () => {
      counters.refreshAssets += 1;
    },
    bumpRevision: () => {
      counters.bumpRevision += 1;
    },
    setProgress: (payload: unknown) => {
      counters.progress.push(payload);
    },
    setComplete: () => {
      counters.completions += 1;
    },
    resetIndexing: () => {
      counters.indexingResets += 1;
    },
    resetAll: () => {
      for (const store of [tree, tags, links, outgoing, assets]) {
        store.state.appliedBatches.length = 0;
        store.state.resets = 0;
        store.state.invalidations = 0;
        store.state.loads = 0;
        store.state.loadRecordCalls = 0;
      }
      counters.refreshVaultTree = 0;
      counters.refreshAssets = 0;
      counters.bumpRevision = 0;
      counters.indexingResets = 0;
      counters.progress.length = 0;
      counters.completions = 0;
    },
  };
});

vi.mock("@workspace/views", () => ({
  bumpVaultRevision: stores.bumpRevision,
  subscribeVaultRevision: () => () => {},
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
    subscribe: () => () => {},
    getState: () => ({
      applyVaultChanges: stores.tree.applyVaultChanges,
      reset: stores.tree.reset,
    }),
  },
}));

vi.mock("../../features/tags", () => ({
  useVaultTagsStore: {
    getState: () => ({
      apply: stores.tags.apply,
      load: stores.tags.load,
      loadRecords: stores.tags.loadRecords,
      reset: stores.tags.reset,
    }),
  },
}));

// vaultOwners deep-imports the defining store module (boot severance);
// mock that path too or the real store runs against the platform mock.
vi.mock("../../features/tags/vaultTagsStore", () => ({
  useVaultTagsStore: {
    getState: () => ({
      apply: stores.tags.apply,
      load: stores.tags.load,
      loadRecords: stores.tags.loadRecords,
      reset: stores.tags.reset,
    }),
  },
}));

vi.mock("../stores/backlinksStore", () => ({
  useBacklinksStore: {
    getState: () => ({
      apply: stores.links.apply,
      invalidateAll: stores.links.invalidateAll,
      reset: stores.links.reset,
    }),
  },
}));

vi.mock("../stores/outgoingLinksStore", () => ({
  useOutgoingLinksStore: {
    getState: () => ({
      apply: stores.outgoing.apply,
      invalidateAll: stores.outgoing.invalidateAll,
      reset: stores.outgoing.reset,
    }),
  },
}));

vi.mock("../../features/assets", () => ({
  useAssetsStore: {
    getState: () => ({
      applyVaultChanges: stores.assets.applyVaultChanges,
      reset: stores.assets.reset,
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

function appliedPaths(store: typeof stores.tree): Set<string>[] {
  return store.state.appliedBatches.map(
    (batch) => (batch as VaultChangeBatchView).paths,
  );
}

describe("AppEventBridge", () => {
  let bridge: AppEventBridge;

  beforeEach(() => {
    stores.resetAll();
    fakePlatform().reset();
    fakePlatform().setInvokeResult("get_vault_revision", {
      generation: 1,
      revision: 1,
    });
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

    fakePlatform().emit(
      "vault://batch-file-changed",
      makeBatch({
        changes: [makeChange("notes/a.md"), makeChange("notes/b.md")],
      }),
    );

    const expectedPaths = new Set(["notes/a.md", "notes/b.md"]);
    expect(appliedPaths(stores.tree)).toEqual([expectedPaths]);
    expect(appliedPaths(stores.tags)).toEqual([expectedPaths]);
    expect(appliedPaths(stores.links)).toEqual([expectedPaths]);
    expect(appliedPaths(stores.outgoing)).toEqual([expectedPaths]);
    expect(appliedPaths(stores.assets)).toEqual([expectedPaths]);
    expect(stores.counters.bumpRevision).toBe(1);
    expect(change).toEqual(
      expect.objectContaining({
        generation: 1,
        revision: 1,
        paths: expectedPaths,
      }),
    );
  });

  it("delivers a link-only batch to every owner regardless of its origin", async () => {
    await bridge.init("/my-vault");

    fakePlatform().emit(
      "vault://batch-file-changed",
      makeBatch({
        origin: "app",
        revision: 2,
        needsLinkRefresh: true,
      }),
    );

    expect(stores.tree.state.appliedBatches).toHaveLength(1);
    expect(stores.links.state.appliedBatches).toHaveLength(1);
    expect(stores.outgoing.state.appliedBatches).toHaveLength(1);
    expect(stores.counters.bumpRevision).toBe(1);
  });

  it("resets each owner once on a stage generation move and on a newer batch generation", async () => {
    await bridge.init("/my-vault");

    fakePlatform().emit("vault::stage", { generation: 1, stage: "ready" });
    fakePlatform().emit(
      "vault://batch-file-changed",
      makeBatch({ generation: 2, revision: 1 }),
    );
    fakePlatform().emit(
      "vault://batch-file-changed",
      makeBatch({ generation: 1, revision: 2 }),
    );

    expect(stores.tree.state.resets).toBe(2);
    expect(stores.tags.state.resets).toBe(2);
    expect(stores.links.state.resets).toBe(2);
    expect(stores.outgoing.state.resets).toBe(2);
    expect(stores.assets.state.resets).toBe(2);
    expect(stores.counters.indexingResets).toBe(2);
    expect(stores.tree.state.appliedBatches).toHaveLength(1);
  });

  it("revalidates each owner once on indexing completion", async () => {
    await bridge.init("/my-vault");

    fakePlatform().emit("vault://indexing-complete", {
      total: 1,
      duration_ms: 2,
    });

    expect(stores.tags.state.loads).toBe(1);
    expect(stores.links.state.invalidations).toBe(1);
    expect(stores.outgoing.state.invalidations).toBe(1);
    expect(stores.counters.refreshVaultTree).toBe(1);
    expect(stores.counters.refreshAssets).toBe(1);
    expect(stores.counters.bumpRevision).toBe(1);
  });

  it("pulls the host revision on focus and revalidates only on a gap", async () => {
    await bridge.init("/my-vault");
    fakePlatform().emit("vault://batch-file-changed", makeBatch());

    fakePlatform().setInvokeResult("get_vault_revision", {
      generation: 1,
      revision: 2,
    });
    bridge.emit("app:focus", undefined);
    await vi.waitFor(() => expect(stores.tags.state.loads).toBe(1));

    expect(fakePlatform().invocationCount("get_vault_revision")).toBe(1);
    expect(stores.links.state.invalidations).toBe(1);
    expect(stores.counters.refreshVaultTree).toBe(1);

    stores.resetAll();
    fakePlatform().clearInvocations();
    fakePlatform().setInvokeResult("get_vault_revision", {
      generation: 1,
      revision: 2,
    });
    bridge.emit("app:focus", undefined);
    await vi.waitFor(() =>
      expect(fakePlatform().invocationCount("get_vault_revision")).toBe(1),
    );

    expect(stores.tags.state.loads).toBe(0);
    expect(stores.links.state.invalidations).toBe(0);
  });

  it("drops events from the single visibility listener after destroy", async () => {
    await bridge.init("/my-vault");
    const visibility = vi
      .spyOn(Document.prototype, "visibilityState", "get")
      .mockReturnValue("visible");
    fakePlatform().setInvokeResult("get_vault_revision", {
      generation: 1,
      revision: 3,
    });

    document.dispatchEvent(new Event("visibilitychange"));
    await vi.waitFor(() =>
      expect(fakePlatform().invocationCount("get_vault_revision")).toBe(1),
    );

    fakePlatform().clearInvocations();
    bridge.destroy();
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    expect(fakePlatform().invocationCount("get_vault_revision")).toBe(0);
    visibility.mockRestore();
  });

  it("resets every owner when the focus pull adopts a new generation", async () => {
    await bridge.init("/my-vault");
    fakePlatform().setInvokeResult("get_vault_revision", {
      generation: 5,
      revision: 9,
    });

    bridge.emit("app:focus", undefined);
    await vi.waitFor(() => expect(stores.tree.state.resets).toBe(1));

    fakePlatform().emit(
      "vault://batch-file-changed",
      makeBatch({ generation: 4, revision: 10 }),
    );

    expect(stores.tree.state.appliedBatches).toHaveLength(0);
    expect(stores.links.state.resets).toBe(1);
  });
});
