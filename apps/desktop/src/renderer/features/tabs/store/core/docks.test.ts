/**
 * docks slice tests (ADR-043) — dock group open/close/activate/reorder,
 * split/merge, pin/collapse/width, registry defaults, and persistence
 * round-trip + sanitization. Uses a composed test store and a mocked
 * viewRegistry so defaults and descriptors are deterministic.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { create, type StoreApi, type UseBoundStore } from "zustand";
import { createLeaf } from "../../lib/layoutTree";
import type { LayoutNode, TabsWorkspaceSnapshotV2 } from "../../types";
import type { TabsState } from "../types";
import { createCoreSlice } from "../core";
import { createPersistenceSlice } from "../persistence";

type FakeView = {
  type: string;
  name: string;
  icon: () => null;
  side: "left" | "right";
  component: () => null;
  closable?: boolean;
  defaultOpen?: boolean;
  canPin?: boolean;
  keepAlive?: boolean;
};

const { viewMap } = vi.hoisted(() => ({
  viewMap: new Map<
    string,
    {
      type: string;
      name: string;
      icon: () => null;
      side: "left" | "right";
      component: () => null;
      closable?: boolean;
      defaultOpen?: boolean;
      canPin?: boolean;
      keepAlive?: boolean;
    }
  >(),
}));

vi.mock("@workspace/views", () => ({
  viewRegistry: {
    viewTypeForPath: () => "markdown",
    register: (view: {
      type: string;
      icon: () => null;
      side: "left" | "right";
    }) => {
      viewMap.set(view.type, view as never);
    },
    unregister: (type: string) => {
      viewMap.delete(type);
    },
    get: (type: string) => viewMap.get(type),
    getBySide: (side: "left" | "right") =>
      [...viewMap.values()].filter((view) => view.side === side),
    getAll: () => [...viewMap.values()],
  },
  viewStateRegistry: {
    harvest: () => undefined,
    register: () => ({ dispose: () => {} }),
  },
}));

type TestStore = UseBoundStore<StoreApi<TabsState>>;

function createTestStore(): TestStore {
  const initialLeaf = createLeaf();
  return create<TabsState>()(
    (set, get, api) =>
      ({
        tabs: {},
        root: initialLeaf as LayoutNode,
        activePaneId: initialLeaf.id,
        persistVersion: 0,
        docks: {},
        ...createCoreSlice(set, get, api),
        ...createPersistenceSlice(set, get, api),
      }) as unknown as TabsState,
  );
}

function registerView(view: FakeView): void {
  viewMap.set(view.type, view);
}

function registerRightViews(types: string[]): void {
  viewMap.clear();
  for (const type of types) {
    registerView({
      type,
      name: type,
      icon: () => null,
      side: "right",
      component: () => null,
    });
  }
}

function rightDock(store: TestStore) {
  return store.getState().docks.right;
}

function groupTabs(store: TestStore, groupId: string): string[] {
  const dock = rightDock(store);
  return dock?.groups.find((g) => g.id === groupId)?.tabIds ?? [];
}

describe("docks slice", () => {
  let store: TestStore;

  beforeEach(() => {
    viewMap.clear();
    registerView({
      type: "file-tree",
      name: "Files",
      icon: () => null,
      side: "left",
      component: () => null,
    });
    registerView({
      type: "backlinks",
      name: "Backlinks",
      icon: () => null,
      side: "right",
      component: () => null,
    });
    registerView({
      type: "tags",
      name: "Tags",
      icon: () => null,
      side: "right",
      component: () => null,
    });
    store = createTestStore();
  });

  describe("dockBuildDefaults", () => {
    it("builds one group per side: defaultOpen views in registration order, first active", () => {
      store.getState().dockBuildDefaults("right");
      const dock = rightDock(store)!;
      expect(dock.groups).toHaveLength(1);
      expect(dock.groups[0].tabIds).toEqual([
        "dock-right:backlinks",
        "dock-right:tags",
      ]);
      expect(dock.groups[0].activeTabId).toBe("dock-right:backlinks");
      expect(Object.keys(dock.tabs)).toEqual([
        "dock-right:backlinks",
        "dock-right:tags",
      ]);
    });

    it("defaults: left open, right collapsed, width 300", () => {
      store.getState().dockBuildDefaults("right");
      store.getState().dockBuildDefaults("left");
      expect(rightDock(store)!.collapsed).toBe(true);
      expect(store.getState().docks.left!.collapsed).toBe(false);
      expect(rightDock(store)!.width).toBe(300);
    });

    it("skips views with defaultOpen: false", () => {
      registerView({
        type: "assets",
        name: "Assets",
        icon: () => null,
        side: "right",
        component: () => null,
        defaultOpen: false,
      });
      store.getState().dockBuildDefaults("right");
      expect(groupTabs(store, "dock-right")).toEqual([
        "dock-right:backlinks",
        "dock-right:tags",
      ]);
    });

    it("is a no-op once the side exists (no extra dock persist bump)", () => {
      store.getState().dockBuildDefaults("right");
      const version = store.getState().dockPersistVersion;
      store.getState().dockBuildDefaults("right");
      expect(store.getState().dockPersistVersion).toBe(version);
    });
  });

  describe("dockOpenView", () => {
    it("returns null for a view registered on the other side", () => {
      const id = store.getState().dockOpenView("right", "file-tree");
      expect(id).toBeNull();
    });

    it("returns null for unknown view types", () => {
      expect(store.getState().dockOpenView("right", "nope")).toBeNull();
    });

    it("opens a new tab (defaultOpen: false view), activates it, and appends", () => {
      registerView({
        type: "assets",
        name: "Assets",
        icon: () => null,
        side: "right",
        component: () => null,
        defaultOpen: false,
      });
      store.getState().dockBuildDefaults("right");
      const id = store.getState().dockOpenView("right", "assets")!;
      expect(id).toBe("dock-right:assets");
      expect(groupTabs(store, "dock-right")).toEqual([
        "dock-right:backlinks",
        "dock-right:tags",
        "dock-right:assets",
      ]);
      expect(rightDock(store)!.groups[0].activeTabId).toBe("dock-right:assets");
    });

    it("inserts a newly opened view at its registry position", () => {
      registerRightViews(["backlinks", "outgoing-links", "tags"]);
      store.getState().dockBuildDefaults("right");
      store.getState().dockOpenView("right", "outgoing-links");
      expect(groupTabs(store, "dock-right")).toEqual([
        "dock-right:backlinks",
        "dock-right:outgoing-links",
        "dock-right:tags",
      ]);
    });

    it("dedupes: activating an already-open view adds no tab", () => {
      store.getState().dockBuildDefaults("right");
      const version = store.getState().dockPersistVersion;
      const tabVersion = store.getState().persistVersion;
      const id = store.getState().dockOpenView("right", "backlinks");
      expect(id).toBe("dock-right:backlinks");
      expect(groupTabs(store, "dock-right")).toHaveLength(2);
      expect(rightDock(store)!.groups[0].activeTabId).toBe(
        "dock-right:backlinks",
      );
      // Dock chrome persists through its own counter; tab structure is untouched.
      expect(store.getState().dockPersistVersion).toBe(version + 1);
      expect(store.getState().persistVersion).toBe(tabVersion);
    });

    it("opens into the group given by groupId", () => {
      registerView({
        type: "assets",
        name: "Assets",
        icon: () => null,
        side: "right",
        component: () => null,
        defaultOpen: false,
      });
      store.getState().dockBuildDefaults("right");
      store.getState().dockSplitGroup("right", "dock-right:tags", "after");
      const second = rightDock(store)!.groups[1];
      const id = store.getState().dockOpenView("right", "assets", {
        groupId: second.id,
      })!;
      const target = rightDock(store)!.groups.find((g) => g.id === second.id)!;
      expect(id).toBe(`${second.id}:assets`);
      expect(target.tabIds).toContain(id);
      expect(target.activeTabId).toBe(id);
      expect(groupTabs(store, "dock-right")).toEqual(["dock-right:backlinks"]);
    });
  });

  describe("dockCloseTab", () => {
    it("removes the tab and activates the neighbor at the same index", () => {
      store.getState().dockBuildDefaults("right");
      store.getState().dockCloseTab("right", "dock-right:backlinks");
      const dock = rightDock(store)!;
      expect(groupTabs(store, "dock-right")).toEqual(["dock-right:tags"]);
      expect(dock.groups[0].activeTabId).toBe("dock-right:tags");
    });

    it("removes the group when the last tab closes", () => {
      store.getState().dockBuildDefaults("right");
      store.getState().dockSetCollapsed("right", false);
      store.getState().dockCloseTab("right", "dock-right:backlinks");
      store.getState().dockCloseTab("right", "dock-right:tags");
      expect(rightDock(store)!.groups).toHaveLength(0);
      expect(rightDock(store)!.collapsed).toBe(true);
    });

    it("no-ops for closable: false views", () => {
      registerView({
        type: "fixed",
        name: "Fixed",
        icon: () => null,
        side: "right",
        component: () => null,
        closable: false,
      });
      store.getState().dockOpenView("right", "fixed");
      store.getState().dockCloseTab("right", "dock-right:fixed");
      expect(groupTabs(store, "dock-right")).toContain("dock-right:fixed");
    });
  });

  describe("dockReorderTabs", () => {
    it("moves a tab within its group", () => {
      store.getState().dockBuildDefaults("right");
      store.getState().dockReorderTabs("right", "dock-right", 0, 1);
      expect(groupTabs(store, "dock-right")).toEqual([
        "dock-right:tags",
        "dock-right:backlinks",
      ]);
    });

    it("ignores out-of-range indices", () => {
      store.getState().dockBuildDefaults("right");
      const version = store.getState().dockPersistVersion;
      store.getState().dockReorderTabs("right", "dock-right", 0, 5);
      store.getState().dockReorderTabs("right", "dock-right", -1, 1);
      expect(store.getState().dockPersistVersion).toBe(version);
    });
  });

  describe("dockSplitGroup / dockMergeTab", () => {
    it("splits a tab into a new group placed after/before the source", () => {
      store.getState().dockBuildDefaults("right");
      store.getState().dockSplitGroup("right", "dock-right:tags", "after");
      const dock = rightDock(store)!;
      expect(dock.groups).toHaveLength(2);
      expect(dock.groups[0].tabIds).toEqual(["dock-right:backlinks"]);
      expect(dock.groups[1].tabIds).toEqual(["dock-right:tags"]);
      expect(dock.groups[1].activeTabId).toBe("dock-right:tags");

      store
        .getState()
        .dockSplitGroup("right", "dock-right:backlinks", "before");
      const dock2 = rightDock(store)!;
      expect(dock2.groups[0].tabIds).toEqual(["dock-right:backlinks"]);
      expect(dock2.groups[1].tabIds).toEqual(["dock-right:tags"]);
    });

    it("removes the source group when the split emptied it", () => {
      store.getState().dockBuildDefaults("right");
      store.getState().dockCloseTab("right", "dock-right:tags");
      // only backlinks remains; splitting it leaves an empty source
      store.getState().dockSplitGroup("right", "dock-right:backlinks", "after");
      expect(rightDock(store)!.groups).toHaveLength(1);
      expect(rightDock(store)!.groups[0].tabIds).toEqual([
        "dock-right:backlinks",
      ]);
    });

    it("merges a tab into a target group and drops the emptied source", () => {
      store.getState().dockBuildDefaults("right");
      store.getState().dockSplitGroup("right", "dock-right:tags", "after");
      const second = rightDock(store)!.groups[1];
      store.getState().dockMergeTab("right", "dock-right:tags", "dock-right");
      const dock = rightDock(store)!;
      expect(dock.groups).toHaveLength(1);
      expect(groupTabs(store, "dock-right")).toEqual([
        "dock-right:backlinks",
        "dock-right:tags",
      ]);
      expect(dock.groups[0].activeTabId).toBe("dock-right:tags");
      expect(dock.groups[0].id).not.toBe(second.id);
    });

    it("keeps group sizes normalized after split, resize, and merge", () => {
      store.getState().dockBuildDefaults("right");
      store.getState().dockSplitGroup("right", "dock-right:tags", "after");
      let groups = rightDock(store)!.groups;
      expect(groups.map((group) => group.size)).toEqual([0.5, 0.5]);

      store.getState().dockResizeGroups("right", [3, 1]);
      groups = rightDock(store)!.groups;
      expect(groups.map((group) => group.size)).toEqual([0.75, 0.25]);

      store.getState().dockMergeTab("right", "dock-right:tags", "dock-right");
      groups = rightDock(store)!.groups;
      expect(groups).toHaveLength(1);
      expect(groups[0].size).toBe(1);
    });

    it("normalizes committed group sizes with the shared layout helper and bumps persistence", () => {
      store.getState().dockBuildDefaults("right");
      store.getState().dockSplitGroup("right", "dock-right:tags", "after");
      const version = store.getState().dockPersistVersion;
      const root = store.getState().root;
      const width = rightDock(store)!.width;

      store.getState().dockResizeGroups("right", [0.05, 0.95]);

      const dock = rightDock(store)!;
      expect(dock.groups.map((group) => group.size)).toEqual([0.1, 0.9]);
      expect(dock.width).toBe(width);
      expect(store.getState().root).toBe(root);
      expect(store.getState().dockPersistVersion).toBe(version + 1);
    });

    it("rejects invalid group sizes without touching the dock or its persistence version", () => {
      store.getState().dockBuildDefaults("right");
      store.getState().dockSplitGroup("right", "dock-right:tags", "after");
      const before = rightDock(store)!.groups.map((group) => group.size);
      const version = store.getState().dockPersistVersion;

      store.getState().dockResizeGroups("right", [0.6]);
      store.getState().dockResizeGroups("right", [0.6, Number.NaN]);
      store.getState().dockResizeGroups("right", [0.6, 0]);

      expect(rightDock(store)!.groups.map((group) => group.size)).toEqual(
        before,
      );
      expect(store.getState().dockPersistVersion).toBe(version);
    });

    it("reopens an emptied, auto-collapsed dock into a fresh group", () => {
      store.getState().dockBuildDefaults("right");
      store.getState().dockCloseTab("right", "dock-right:backlinks");
      store.getState().dockCloseTab("right", "dock-right:tags");
      expect(rightDock(store)!.groups).toHaveLength(0);

      store.getState().dockOpenView("right", "backlinks", { expand: true });
      const dock = rightDock(store)!;
      expect(dock.groups).toHaveLength(1);
      expect(dock.groups[0].tabIds).toHaveLength(1);
      expect(dock.groups[0].tabIds[0]).toContain(":backlinks");
      expect(dock.groups[0].size).toBe(1);
      expect(dock.collapsed).toBe(false);
    });
  });

  describe("dockSetPinned / dockSetCollapsed / dockSetWidth", () => {
    it("updates values and bumps the dock persist counter", () => {
      store.getState().dockBuildDefaults("right");
      const version = store.getState().dockPersistVersion;
      store.getState().dockSetPinned("right", "dock-right:tags", true);
      expect(rightDock(store)!.tabs["dock-right:tags"].pinned).toBe(true);
      store.getState().dockSetCollapsed("right", false);
      expect(rightDock(store)!.collapsed).toBe(false);
      store.getState().dockSetWidth("right", 320);
      expect(rightDock(store)!.width).toBe(320);
      expect(store.getState().dockPersistVersion).toBe(version + 3);
    });

    it("does not bump the dock persist counter for no-op values", () => {
      store.getState().dockBuildDefaults("right");
      const version = store.getState().dockPersistVersion;
      store.getState().dockSetCollapsed("right", true);
      store.getState().dockSetWidth("right", 240);
      expect(store.getState().dockPersistVersion).toBe(version);
    });
  });

  describe("persistence round-trip", () => {
    it("serializes docks and restores them on hydrate", () => {
      store.getState().dockBuildDefaults("right");
      store.getState().dockOpenView("right", "backlinks", { expand: true });
      store.getState().dockSetPinned("right", "dock-right:tags", true);
      store.getState().dockSetWidth("right", 300);
      const snapshot = store.getState().toWorkspaceSnapshot();

      const fresh = createTestStore();
      fresh.getState().hydrateFromWorkspaceSnapshot(snapshot);
      const dock = rightDock(fresh)!;
      expect(dock.collapsed).toBe(false);
      expect(dock.width).toBe(300);
      expect(dock.groups[0].tabIds).toEqual([
        "dock-right:backlinks",
        "dock-right:tags",
      ]);
      expect(dock.groups[0].activeTabId).toBe("dock-right:backlinks");
      expect(dock.tabs["dock-right:tags"].pinned).toBe(true);
    });

    it("rebuilds registry defaults when the snapshot has no docks", () => {
      const fresh = createTestStore();
      const snapshot: TabsWorkspaceSnapshotV2 = {
        version: 2,
        root: fresh.getState().root as never,
        activePaneId: fresh.getState().activePaneId,
        tabs: [],
      };
      fresh.getState().hydrateFromWorkspaceSnapshot(snapshot);
      expect(rightDock(fresh)!.groups[0].tabIds).toEqual([
        "dock-right:backlinks",
        "dock-right:tags",
      ]);
    });

    it("backfills a view registered after the snapshot, next to its neighbour", () => {
      store.getState().dockBuildDefaults("right");
      const snapshot = store.getState().toWorkspaceSnapshot();

      registerRightViews(["backlinks", "outgoing-links", "tags"]);

      const fresh = createTestStore();
      fresh.getState().hydrateFromWorkspaceSnapshot(snapshot);
      expect(groupTabs(fresh, "dock-right")).toEqual([
        "dock-right:backlinks",
        "dock-right:outgoing-links",
        "dock-right:tags",
      ]);
    });

    it("keeps explicitly closed views closed across hydrate and reopen", () => {
      registerRightViews(["backlinks", "outgoing-links", "tags"]);
      store.getState().dockBuildDefaults("right");
      store.getState().dockCloseTab("right", "dock-right:outgoing-links");

      const closedSnapshot = store.getState().toWorkspaceSnapshot();
      const fresh = createTestStore();
      fresh.getState().hydrateFromWorkspaceSnapshot(closedSnapshot);
      expect(groupTabs(fresh, "dock-right")).toEqual([
        "dock-right:backlinks",
        "dock-right:tags",
      ]);

      fresh.getState().dockOpenView("right", "outgoing-links");
      const reopenedSnapshot = fresh.getState().toWorkspaceSnapshot();
      const third = createTestStore();
      third.getState().hydrateFromWorkspaceSnapshot(reopenedSnapshot);
      expect(groupTabs(third, "dock-right")).toEqual([
        "dock-right:backlinks",
        "dock-right:outgoing-links",
        "dock-right:tags",
      ]);
    });

    it("preserves unknown plugin dock tabs on hydrate so lazy registration survives", () => {
      store.getState().dockBuildDefaults("right");
      const snapshot = store
        .getState()
        .toWorkspaceSnapshot() as TabsWorkspaceSnapshotV2;
      const docks = snapshot.docks!.right!;
      docks.tabs["dock-right:ghost"] = {
        id: "dock-right:ghost",
        viewType: "ghost",
        pinned: false,
      };
      docks.groups[0].tabIds.push("dock-right:ghost");
      docks.groups[0].activeTabId = "dock-right:backlinks";
      docks.tabs["dock-right:backlinks"] = {
        ...docks.tabs["dock-right:backlinks"],
        pinned: true,
      };

      const fresh = createTestStore();
      fresh.getState().hydrateFromWorkspaceSnapshot(snapshot);
      const dock = rightDock(fresh)!;
      expect(dock.tabs["dock-right:ghost"]).toBeDefined();
      expect(groupTabs(fresh, "dock-right")).toContain("dock-right:ghost");
    });
  });
});
