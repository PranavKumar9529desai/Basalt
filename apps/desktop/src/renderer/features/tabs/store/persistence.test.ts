import { create, type StoreApi, type UseBoundStore } from "zustand";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createCoreSlice } from "./core";
import { createPersistenceSlice } from "./persistence";
import { ROOT_PANE_ID } from "../lib/constants";
import type { TabId, TabModel, LayoutNode } from "../types";
import type { TabsWorkspaceSnapshotV3 } from "../types";
import type { TabsState } from "./types";
import { createLeaf, findLeaf } from "../lib/layoutTree";

type TestStore = UseBoundStore<StoreApi<TabsState>>;

vi.mock("@workspace/views", () => ({
  viewRegistry: {
    viewTypeForPath: () => "markdown",
    getBySide: () => [],
    get: () => undefined,
    getAll: () => [],
    register: vi.fn(),
    unregister: vi.fn(),
  },
  viewStateRegistry: {
    harvest: () => undefined,
    register: () => ({ dispose: () => {} }),
  },
}));

function createTestStore(): TestStore {
  const initialLeaf = createLeaf();
  return create<TabsState>()(
    (set, get, api) =>
      ({
        tabs: {} as Record<TabId, TabModel>,
        root: initialLeaf as LayoutNode,
        activePaneId: initialLeaf.id,
        persistVersion: 0,
        docks: {},

        ...createCoreSlice(set, get, api),
        ...createPersistenceSlice(set, get, api),
      }) as unknown as TabsState,
  );
}

/** The tab group of the currently active pane (the ADR-043 equivalent of the
 * removed flat `pane`). */
function activeGroup(store: TestStore) {
  const { root, activePaneId } = store.getState();
  return findLeaf(root, activePaneId)?.tabGroup ?? null;
}

describe("tabs persistence", () => {
  let store: TestStore;
  beforeEach(() => {
    store = createTestStore();
  });

  it("serializes open tabs + layout tree into a v3 snapshot", () => {
    const a = store.getState().openTab({ path: "a.md" }, { activate: false });
    const b = store.getState().openTab({ path: "b.md" }, { activate: false });
    store.getState().activateTab(a);
    const snap = store.getState().toWorkspaceSnapshot();
    expect(snap.version).toBe(3);
    expect(snap.tabs).toHaveLength(2);
    expect("root" in snap && snap.root).toBeDefined();
    const root = (snap as TabsWorkspaceSnapshotV3).root;
    expect(root.type).toBe("leaf");
    expect(root.type === "leaf" ? root.tabGroup.tabIds : []).toEqual([a, b]);
    expect(root.type === "leaf" ? root.tabGroup.activeTabId : null).toBe(a);
    expect(snap.tabs[0]).not.toHaveProperty("isPreview");
    expect(snap.tabs[0]).not.toHaveProperty("linkedGroup");
    expect(snap.tabs[0]).not.toHaveProperty("lastAccessedAt");
    expect(root.type === "leaf" ? root.tabGroup : {}).not.toHaveProperty(
      "previewTabId",
    );
  });

  it("never serializes transient fields (line, renameOnOpen)", () => {
    store.getState().openTab({ path: "a.md", line: 12, renameOnOpen: true });
    const snap = store.getState().toWorkspaceSnapshot();
    const serialized = snap.tabs[0];
    expect(serialized).not.toHaveProperty("line");
    expect(serialized).not.toHaveProperty("renameOnOpen");
    // viewType IS persisted (graph tabs must survive restart).
    expect(serialized).toHaveProperty("viewType", "markdown");
  });

  it("persists stacked mode in the layout tree", () => {
    store.getState().openTab({ path: "stacked.md" });
    store.getState().toggleStackedTabs();
    const snapshot = store.getState().toWorkspaceSnapshot();
    if (snapshot.version !== 3)
      throw new Error("Expected v3 workspace snapshot");
    expect(snapshot.root.type).toBe("leaf");
    if (snapshot.root.type === "leaf") {
      expect(snapshot.root.tabGroup.isStacked).toBe(true);
    }
    store.getState().reset();
    store.getState().hydrateFromWorkspaceSnapshot(snapshot);
    expect(activeGroup(store)?.isStacked).toBe(true);
  });
  it("persists and restores tab viewState across snapshots", () => {
    const id = store.getState().openTab({ path: "note.md" });
    const viewState = {
      type: "markdown" as const,
      scroll: { top: 320, anchorLine: 18, anchorOffset: 6 },
      selection: { anchor: 400, head: 400 },
      folds: { lines: 100, folds: [{ from: 5, to: 12 }] },
      mode: "edit" as const,
    };
    store.getState().setTabViewState(id, viewState);

    const snapshot = store.getState().toWorkspaceSnapshot();
    expect(snapshot.tabs[0]?.viewState).toEqual(viewState);

    store.getState().reset();
    expect(store.getState().tabs[id]).toBeUndefined();

    store.getState().hydrateFromWorkspaceSnapshot(snapshot);
    expect(store.getState().tabs[id]?.viewState).toEqual(viewState);
  });

  it("round-trips: snapshot -> reset -> hydrate restores state", () => {
    const a = store.getState().openTab({ path: "a.md" }, { activate: false });
    const b = store.getState().openTab({ path: "b.md" }, { activate: false });
    // open-order is [a, b]; make a active, then hydrate.
    store.getState().activateTab(a);
    store.getState().markTabDirty(a, true);

    const snap = store.getState().toWorkspaceSnapshot();
    // Dirty state is owned by the working-copy registry, not the snapshot.
    expect(snap.tabs.find((tab) => tab.id === a)).not.toHaveProperty("isDirty");

    store.getState().reset();
    expect(activeGroup(store)?.tabIds).toHaveLength(1);

    store.getState().hydrateFromWorkspaceSnapshot(snap);
    const s = store.getState();
    expect(activeGroup(store)?.tabIds).toEqual([a, b]);
    expect(activeGroup(store)?.activeTabId).toBe(a);
    // Restored tabs start clean; the editor controller replants the flag.
    expect(s.tabRuntime[a]?.isDirty).toBe(false);
    expect(s.tabs[a]?.path).toBe("a.md");
    // Layout tree is restored
    expect(s.root).toBeDefined();
    expect(s.root.type).toBe("leaf");
  });

  it("round-trips pane fractions, dock width and dock group sizes", () => {
    store.getState().openTab({ path: "a.md" });
    store.getState().openTab({ path: "b.md" });
    store.getState().splitActivePane("vertical");
    const split = store.getState().root;
    if (split.type !== "split") throw new Error("Expected a split root");
    store.getState().resizeSplit(split.id, [0.35, 0.65]);

    store.setState({
      docks: {
        left: {
          collapsed: false,
          width: 420,
          groups: [
            { id: "g1", tabIds: ["dt1"], activeTabId: "dt1", size: 0.3 },
            { id: "g2", tabIds: ["dt2"], activeTabId: "dt2", size: 0.7 },
          ],
          tabs: {
            dt1: { id: "dt1", viewType: "file-tree", pinned: false },
            dt2: { id: "dt2", viewType: "backlinks", pinned: false },
          },
          closedViewTypes: [],
        },
      },
    });

    const snapshot = store.getState().toWorkspaceSnapshot();
    if (snapshot.version !== 3) throw new Error("Expected a v3 snapshot");
    const savedSplit = snapshot.root;
    if (savedSplit.type !== "split") throw new Error("Expected a split root");
    expect(savedSplit.children.map((child) => child.size)).toEqual([
      0.35, 0.65,
    ]);
    expect(snapshot.docks?.left?.width).toBe(420);
    expect(snapshot.docks?.left?.groups.map((group) => group.size)).toEqual([
      0.3, 0.7,
    ]);

    store.getState().reset();
    store.getState().hydrateFromWorkspaceSnapshot(snapshot);
    const restored = store.getState();
    // Pane sizes stay fractions and the dock keeps its pixel width: neither
    // depends on how large the window was when the snapshot was written.
    expect(restored.root.type).toBe("split");
    if (restored.root.type === "split") {
      expect(restored.root.children.map((child) => child.size)).toEqual([
        0.35, 0.65,
      ]);
    }
    expect(restored.docks.left?.width).toBe(420);
    expect(restored.docks.left?.groups.map((group) => group.size)).toEqual([
      0.3, 0.7,
    ]);
  });

  it("migrates pane fractions, dock width and dock group sizes from a v2 snapshot", () => {
    const snapshot = {
      version: 2,
      activePaneId: "pane-1",
      root: {
        id: "split-1",
        type: "split",
        orientation: "horizontal",
        children: [
          {
            id: "pane-1",
            type: "leaf",
            tabGroup: {
              id: "group-1",
              tabIds: ["tab:a"],
              activeTabId: "tab:a",
              previewTabId: null,
            },
            size: 0.35,
          },
          {
            id: "pane-2",
            type: "leaf",
            tabGroup: {
              id: "group-2",
              tabIds: ["tab:b"],
              activeTabId: "tab:b",
              previewTabId: null,
            },
            size: 0.65,
          },
        ],
      },
      tabs: [
        {
          id: "tab:a",
          path: "a.md",
          title: "a",
          viewType: "markdown",
          isPinned: false,
          isPreview: true,
          createdAt: 0,
        },
        {
          id: "tab:b",
          path: "b.md",
          title: "b",
          viewType: "markdown",
          isPinned: false,
          createdAt: 0,
        },
      ],
      docks: {
        left: {
          collapsed: false,
          width: 420,
          groups: [
            { id: "g1", tabIds: ["dt1"], activeTabId: "dt1", size: 0.3 },
            { id: "g2", tabIds: ["dt2"], activeTabId: "dt2", size: 0.7 },
          ],
          tabs: {
            dt1: { id: "dt1", viewType: "file-tree", pinned: false },
            dt2: { id: "dt2", viewType: "backlinks", pinned: false },
          },
        },
      },
    } as never;

    store.getState().hydrateFromWorkspaceSnapshot(snapshot);
    const restored = store.getState();
    expect(restored.root.type).toBe("split");
    if (restored.root.type === "split") {
      expect(restored.root.children.map((child) => child.size)).toEqual([
        0.35, 0.65,
      ]);
    }
    expect(restored.docks.left?.width).toBe(420);
    expect(restored.docks.left?.groups.map((group) => group.size)).toEqual([
      0.3, 0.7,
    ]);
  });

  it("restores a tab that was dirty in an old snapshot as clean", () => {
    const snapshot = {
      version: 1,
      panes: [
        {
          id: ROOT_PANE_ID,
          tabIds: ["tab:dirty.md"],
          activeTabId: "tab:dirty.md",
          previewTabId: null,
        },
      ],
      tabs: [
        {
          id: "tab:dirty.md",
          path: "dirty.md",
          title: "dirty",
          isPinned: false,
          isPreview: false,
          isDirty: true,
          createdAt: 0,
          lastAccessedAt: 0,
        },
      ],
    } as never;
    store.getState().hydrateFromWorkspaceSnapshot(snapshot);
    // Uncommitted bytes are flushed on quit (working-copy registry); the
    // restored tab itself is clean because the buffer is not in the snapshot.
    expect(store.getState().tabRuntime["tab:dirty.md"]?.isDirty).toBe(false);
    expect(store.getState().tabs["tab:dirty.md"]?.path).toBe("dirty.md");
  });

  it("clears forced view-tab pins when migrating a pre-v3 snapshot", () => {
    const snapshot = {
      version: 2,
      activePaneId: "pane-1",
      root: {
        id: "pane-1",
        type: "leaf",
        tabGroup: {
          id: "group-1",
          tabIds: ["tab:graph"],
          activeTabId: "tab:graph",
        },
      },
      tabs: [
        {
          id: "tab:graph",
          path: "view://graph",
          title: "Graph",
          viewType: "graph",
          isPinned: true,
          isDirty: false,
          createdAt: 0,
        },
      ],
    } as never;
    store.getState().hydrateFromWorkspaceSnapshot(snapshot);
    expect(store.getState().tabs["tab:graph"]?.isPinned).toBe(false);
  });

  it("keeps an explicit view-tab pin in a v3 snapshot", () => {
    const snapshot = {
      version: 3,
      activePaneId: "pane-1",
      root: {
        id: "pane-1",
        type: "leaf",
        tabGroup: {
          id: "group-1",
          tabIds: ["tab:graph"],
          activeTabId: "tab:graph",
        },
      },
      tabs: [
        {
          id: "tab:graph",
          path: "view://graph",
          title: "Graph",
          viewType: "graph",
          isPinned: true,
          isDirty: false,
          createdAt: 0,
        },
      ],
    } as never;
    store.getState().hydrateFromWorkspaceSnapshot(snapshot);
    expect(store.getState().tabs["tab:graph"]?.isPinned).toBe(true);
  });

  it("ignores snapshots with an unknown version (no-op hydrate)", () => {
    const a = store.getState().openTab({ path: "a.md" });
    const before = activeGroup(store)?.tabIds;
    store
      .getState()
      .hydrateFromWorkspaceSnapshot({ version: 99, tabs: [] } as never);
    expect(activeGroup(store)?.tabIds).toEqual(before);
    expect(store.getState().tabs[a]).toBeDefined();
  });

  it("accepts legacy `groups` format as `panes`", () => {
    const snapshot = {
      version: 1,
      groups: [
        {
          id: ROOT_PANE_ID,
          tabIds: ["tab:x.md"],
          activeTabId: "tab:x.md",
          previewTabId: null,
        },
      ],
      tabs: [
        {
          id: "tab:x.md",
          path: "x.md",
          title: "x",
          isPinned: false,
          isPreview: false,
          createdAt: 0,
          lastAccessedAt: 0,
        },
      ],
    } as never;
    store.getState().hydrateFromWorkspaceSnapshot(snapshot);
    expect(activeGroup(store)?.tabIds).toEqual(["tab:x.md"]);
    expect(activeGroup(store)?.activeTabId).toBe("tab:x.md");
  });

  it("restores `viewType`, defaulting to markdown", () => {
    const snapshot = {
      version: 1,
      panes: [
        {
          id: ROOT_PANE_ID,
          tabIds: ["tab:x.md"],
          activeTabId: "tab:x.md",
          previewTabId: null,
        },
      ],
      tabs: [
        {
          id: "tab:x.md",
          path: "x.md",
          title: "x",
          isPinned: false,
          isPreview: false,
          createdAt: 0,
          lastAccessedAt: 0,
          viewType: "canvas",
        },
      ],
    } as never;
    store.getState().hydrateFromWorkspaceSnapshot(snapshot);
    expect(store.getState().tabs["tab:x.md"]?.viewType).toBe("canvas");
  });

  it("keeps viewType when present on a current-format tab", () => {
    const snapshot = {
      version: 1,
      panes: [
        {
          id: ROOT_PANE_ID,
          tabIds: ["tab:x.md"],
          activeTabId: "tab:x.md",
          previewTabId: null,
        },
      ],
      tabs: [
        {
          id: "tab:x.md",
          path: "x.md",
          title: "x",
          isPinned: false,
          isPreview: false,
          createdAt: 0,
          lastAccessedAt: 0,
          viewType: "markdown",
        },
      ],
    } as never;
    store.getState().hydrateFromWorkspaceSnapshot(snapshot);
    expect(store.getState().tabs["tab:x.md"]?.viewType).toBe("markdown");
  });

  it("drops tabIds that reference missing tabs and restores to a surviving tab", () => {
    const snapshot = {
      version: 2,
      root: {
        id: "pane-root",
        type: "leaf",
        tabGroup: {
          id: "group-root",
          tabIds: ["tab:real.md", "tab:ghost.md"],
          activeTabId: "tab:ghost.md",
          previewTabId: null,
        },
      },
      activePaneId: "pane-root",
      tabs: [
        {
          id: "tab:real.md",
          path: "real.md",
          title: "real",
          isPinned: false,
          isPreview: false,
          createdAt: 0,
          lastAccessedAt: 0,
        },
      ],
    } as never;
    store.getState().hydrateFromWorkspaceSnapshot(snapshot);
    expect(activeGroup(store)?.tabIds).toEqual(["tab:real.md"]);
    expect(activeGroup(store)?.activeTabId).toBe("tab:real.md");
  });
});
