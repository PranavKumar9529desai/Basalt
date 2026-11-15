import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SerializedTab, TabsWorkspaceSnapshotV2 } from "../../types";
import { collectLeaves, findLeaf } from "../../lib/layoutTree";
import { createTestStore, type TestStore } from "./testUtils";

vi.mock("@workspace/views", () => ({
  viewRegistry: {
    viewTypeForPath: () => "markdown",
    getBySide: () => [],
    get: () => undefined,
    getAll: () => [],
    register: vi.fn(),
    unregister: vi.fn(),
  },
  viewStateRegistry: { harvest: () => undefined, register: () => ({ dispose: () => {} }) },
}));

describe("persistenceSync slice", () => {
  let store: TestStore;
  beforeEach(() => {
    store = createTestStore();
  });

  const activeGroup = () => {
    const { root, activePaneId } = store.getState();
    return findLeaf(root, activePaneId)?.tabGroup ?? null;
  };

  it("hydration prunes tabs not referenced by any pane (graph-open regression)", () => {
    // A V2 snapshot whose `tabs` map has MORE tabs than the tree references —
    // the exact corrupt state that stranded "view://graph" in the wild: tabs
    // exist in `tabs` but belong to no leaf's tabGroup, so openView finds them
    // and activateTab silently no-ops → "nothing appears".
    const note: SerializedTab = {
      id: "tab:a.md",
      path: "a.md",
      title: "a",
      viewType: "markdown",
      viewMode: "edit",
      isPinned: true,
      isPreview: false,
      isDirty: false,
      createdAt: 0,
      lastAccessedAt: 0,
    };
    const orphanGraph: SerializedTab = {
      id: "tab:view://graph",
      path: "view://graph",
      title: "Graph",
      viewType: "graph",
      viewMode: "edit",
      isPinned: true,
      isPreview: false,
      isDirty: false,
      createdAt: 0,
      lastAccessedAt: 0,
    };
    const snap: TabsWorkspaceSnapshotV2 = {
      version: 2,
      activePaneId: "pane-1",
      root: {
        id: "pane-1",
        type: "leaf",
        tabGroup: {
          id: "group-1",
          tabIds: [note.id],
          activeTabId: note.id,
          previewTabId: null,
        },
      },
      tabs: [note, orphanGraph],
    };

    store.getState().reset();
    store.getState().hydrateFromWorkspaceSnapshot(snap);

    expect(store.getState().tabs).toHaveProperty("tab:a.md");
    expect(store.getState().tabs).not.toHaveProperty("tab:view://graph");
  });

  it("v2 round-trip preserves split layout", () => {
    store.getState().openPinned({ path: "a.md" });
    store.getState().splitActivePane("vertical");
    store.getState().openPinned({ path: "b.md" });

    const snap = store.getState().toWorkspaceSnapshot();
    expect(snap.version).toBe(2);
    if (snap.version === 2) {
      expect(snap.root.type).toBe("split");
    }

    store.getState().reset();
    store.getState().hydrateFromWorkspaceSnapshot(snap);

    const root = store.getState().root;
    expect(root.type).toBe("split");
    const leaves = collectLeaves(root);
    expect(leaves).toHaveLength(2);
  });

  it("split sizes survive the v2 persistence round-trip", () => {
    store.getState().openPinned({ path: "a.md" });
    store.getState().splitActivePane("vertical");
    const firstRoot = store.getState().root;
    if (firstRoot.type !== "split") throw new Error("expected split");
    store.getState().resizeSplit(firstRoot.id, [0.7, 0.3]);

    const snap = store.getState().toWorkspaceSnapshot();
    store.getState().reset();
    store.getState().hydrateFromWorkspaceSnapshot(snap);

    const root = store.getState().root;
    expect(root.type).toBe("split");
    if (root.type === "split") {
      expect(root.children[0].size).toBeCloseTo(0.7, 5);
      expect(root.children[1].size).toBeCloseTo(0.3, 5);
    }
  });
  it("updateTabPaths rewrites history entries so back-nav never targets a dead path", () => {
    const id = store.getState().openPinned({ path: "docs/a.md", title: "a" });
    store.getState().pushTabHistory(id, {
      path: "docs/b.md",
      title: "b",
      viewType: "markdown",
    });

    store.getState().updateTabPaths([{ from: "docs/a.md", to: "notes/a.md" }]);

    const tab = store.getState().tabs[id];
    expect(tab.path).toBe("docs/b.md");
    // The history entry a back-nav would replay must follow the move; a stale
    // path there opens a file that no longer exists.
    const moved = store.getState().tabs[id];
    expect(moved.history?.map((entry) => entry.path)).toEqual([
      "notes/a.md",
      "docs/b.md",
    ]);
  });

  describe("pruneMissingTabs", () => {
    it("closes tabs whose note is gone from the tree and keeps the rest", () => {
      const kept = store.getState().openPinned({ path: "docs/keep.md" });
      const view = store.getState().openPinned({ path: "view://graph" });
      const gone = store.getState().openPinned({ path: "smoke-paste.md" });
      // `openPinned` focuses the newest tab, so the ghost is the active one.
      expect(activeGroup()?.activeTabId).toBe(gone);

      store.getState().pruneMissingTabs(["docs/keep.md", "view://graph"]);

      expect(store.getState().tabs[gone]).toBeUndefined();
      expect(store.getState().tabs[kept]).toBeDefined();
      expect(store.getState().tabs[view]).toBeDefined();
      // Focus falls back to the neighbouring tab instead of an id that no
      // longer exists, and the healed layout is persisted.
      expect(activeGroup()?.activeTabId).toBe(view);
      expect(store.getState().persistVersion).toBeGreaterThan(0);
    });

    it("prunes nothing when the tree did not load", () => {
      store.getState().openPinned({ path: "docs/keep.md" });

      store.getState().pruneMissingTabs([]);

      expect(Object.keys(store.getState().tabs)).toHaveLength(1);
    });

    it("keeps a dirty tab: its bytes exist only in the buffer", () => {
      const dirty = store.getState().openPinned({ path: "unsaved.md" });
      store.getState().markTabDirty(dirty, true);

      store.getState().pruneMissingTabs(["docs/keep.md"]);

      expect(store.getState().tabs[dirty]).toBeDefined();
    });
  });
});
