import { create, type StoreApi, type UseBoundStore } from "zustand";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TabId, TabModel } from "../types";
import type { TabsState } from "./types";

import { createCoreSlice } from "./core";
import { createPersistenceSlice } from "./persistence";
import { collectLeaves, createLeaf, findLeaf } from "../lib/layoutTree";

vi.mock("@workspace/views", () => ({
  viewRegistry: { viewTypeForPath: () => "markdown" },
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
        tabs: {} as Record<TabId, TabModel>,
        root: initialLeaf,
        activePaneId: initialLeaf.id,
        persistVersion: 0,
        ...createCoreSlice(set, get, api),
        ...createPersistenceSlice(set, get, api),
      }) as unknown as TabsState,
  );
}

/** The tab group of the currently active pane (the ADR-025 equivalent of the
 * removed flat `pane`). */
function activeGroup(store: TestStore) {
  const { root, activePaneId } = store.getState();
  return findLeaf(root, activePaneId)?.tabGroup ?? null;
}

describe("tabs core slice", () => {
  let store: TestStore;
  beforeEach(() => {
    store = createTestStore();
  });

  describe("openTab", () => {
    it("creates a durable, unpinned tab with the correct shape", () => {
      const id = store.getState().openTab({ path: "docs/intro.md" });
      const tab = store.getState().tabs[id];
      expect(tab).toMatchObject({
        id,
        path: "docs/intro.md",
        title: "intro",
        viewType: "markdown",
        isPinned: false,
        isDirty: false,
      });
      expect(activeGroup(store)?.activeTabId).toBe(id);
    });

    it("uses an explicit title when provided", () => {
      const id = store
        .getState()
        .openTab({ path: "docs/intro.md", title: "Introduction" });
      expect(store.getState().tabs[id].title).toBe("Introduction");
    });

    it("carries the transient renameOnOpen flag set by note creation", () => {
      const id = store.getState().openTab({
        path: "dir/new.md",
        renameOnOpen: true,
      });
      expect(store.getState().tabs[id].renameOnOpen).toBe(true);
    });

    it("inserts the new tab immediately after the active tab", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const c = store.getState().openTab({ path: "c.md" });
      const b = store.getState().openTab({ path: "b.md" });
      expect(activeGroup(store)?.tabIds).toEqual([a, c, b]);
    });

    it("keeps tabs durable: opening B does not evict A", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const b = store.getState().openTab({ path: "b.md" });
      expect(store.getState().tabs[a].path).toBe("a.md");
      expect(store.getState().tabs[b].path).toBe("b.md");
      expect(Object.keys(store.getState().tabs)).toHaveLength(2);
    });

    it("allows the same note in two tabs (no global dedupe)", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const b = store.getState().openTab({ path: "a.md" });
      expect(a).not.toBe(b);
      expect(Object.keys(store.getState().tabs)).toHaveLength(2);
    });

    it("reuses the active empty placeholder instead of stacking another", () => {
      const empty = store.getState().newEmptyTab();
      const id = store.getState().openTab({ path: "a.md" });
      expect(id).toBe(empty);
      expect(store.getState().tabs[empty].path).toBe("a.md");
      expect(Object.keys(store.getState().tabs)).toHaveLength(1);
    });

    it("does not change activeTabId when activate is false", () => {
      const first = store.getState().openTab({ path: "a.md" });
      store.getState().openTab({ path: "b.md" }, { activate: false });
      expect(activeGroup(store)?.activeTabId).toBe(first);
    });
  });

  describe("openInNewPane", () => {
    it("opens in a fresh pane without cloning the active tab", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const b = store.getState().openInNewPane({ path: "b.md" });

      const leaves = collectLeaves(store.getState().root);
      expect(leaves).toHaveLength(2);
      expect(leaves[0].tabGroup.tabIds).toEqual([a]);
      expect(leaves[1].tabGroup.tabIds).toEqual([b]);
      expect(store.getState().tabs[a].path).toBe("a.md");
      expect(store.getState().tabs[b].path).toBe("b.md");
      expect(store.getState().activePaneId).toBe(leaves[1].id);
    });
  });

  describe("navigateActiveTab", () => {
    it("replaces the active tab and records the outgoing document", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const id = store.getState().navigateActiveTab({ path: "b.md" });
      expect(id).toBe(a);
      const tab = store.getState().tabs[id];
      expect(tab.path).toBe("b.md");
      expect(tab.history?.map((entry) => entry.path)).toEqual(["a.md", "b.md"]);
      expect(tab.historyIndex).toBe(1);

      store.getState().navigateBack(id);
      expect(store.getState().tabs[id].path).toBe("a.md");
      store.getState().navigateForward(id);
      expect(store.getState().tabs[id].path).toBe("b.md");
    });

    it("activates an already-open path instead of duplicating", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const b = store.getState().openTab({ path: "b.md" });
      const id = store.getState().navigateActiveTab({ path: "a.md" });
      expect(id).toBe(a);
      expect(activeGroup(store)?.activeTabId).toBe(a);
      expect(store.getState().tabs[b].path).toBe("b.md");
      expect(Object.keys(store.getState().tabs)).toHaveLength(2);
    });

    it("activates an existing path in another pane rather than duplicating it", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const leftPane = store.getState().activePaneId;
      store.getState().splitActivePane("vertical");
      const rightPane = store.getState().activePaneId;
      const b = store.getState().openTab({ path: "b.md" });
      store.getState().activatePane(leftPane);

      const id = store.getState().navigateActiveTab({ path: "b.md" });

      expect(id).toBe(b);
      expect(store.getState().activePaneId).toBe(rightPane);
      const leaves = collectLeaves(store.getState().root);
      expect(
        leaves.find((leaf) => leaf.id === leftPane)?.tabGroup.tabIds,
      ).toEqual([a]);
      expect(
        leaves.find((leaf) => leaf.id === rightPane)?.tabGroup.tabIds,
      ).toContain(b);
      expect(Object.keys(store.getState().tabs)).toHaveLength(3);
    });

    it("replays view types across markdown, canvas, and asset documents", () => {
      const id = store.getState().openTab({
        path: "note.md",
        viewType: "markdown",
      });
      store
        .getState()
        .navigateActiveTab({ path: "board.canvas", viewType: "canvas" });
      store
        .getState()
        .navigateActiveTab({ path: "img.png", viewType: "asset" });

      expect(store.getState().tabs[id].viewType).toBe("asset");
      expect(
        store.getState().tabs[id].history?.map((entry) => entry.viewType),
      ).toEqual(["markdown", "canvas", "asset"]);

      store.getState().navigateBack(id);
      expect(store.getState().tabs[id].viewType).toBe("canvas");
      expect(store.getState().tabs[id].path).toBe("board.canvas");
      expect(store.getState().tabs[id].docEpoch).toBe(3);

      store.getState().navigateBack(id);
      expect(store.getState().tabs[id].viewType).toBe("markdown");
      expect(store.getState().tabs[id].path).toBe("note.md");
      expect(store.getState().tabs[id].docEpoch).toBe(4);
    });

    it("skips a pinned active tab and targets the most recent unpinned leaf", () => {
      const a = store.getState().openTab({ path: "a.md" });
      store.getState().pinTab(a);
      store.getState().splitActivePane("vertical");
      const b = store.getState().openTab({ path: "b.md" });
      const rightPane = store.getState().activePaneId;
      store.getState().activateTab(a);

      const id = store.getState().navigateActiveTab({ path: "c.md" });
      expect(id).toBe(b);
      expect(store.getState().tabs[a].path).toBe("a.md");
      expect(store.getState().tabs[b].path).toBe("c.md");
      expect(store.getState().activePaneId).toBe(rightPane);
    });

    it("creates a new tab when every visible tab is pinned", () => {
      const a = store.getState().openTab({ path: "a.md" });
      store.getState().pinTab(a);
      const b = store.getState().navigateActiveTab({ path: "b.md" });
      expect(b).not.toBe(a);
      expect(store.getState().tabs[a].path).toBe("a.md");
      expect(store.getState().tabs[b].path).toBe("b.md");
      expect(activeGroup(store)?.tabIds).toEqual([a, b]);
    });

    it("reconciles transient viewType when the path is already open", () => {
      const id = store.getState().openTab({
        path: "scene.excalidraw.md",
        viewType: "markdown",
      });
      const id2 = store.getState().navigateActiveTab({
        path: "scene.excalidraw.md",
        viewType: "drawing",
      });
      expect(id2).toBe(id);
      expect(store.getState().tabs[id].viewType).toBe("drawing");
    });

    it("re-applies renameOnOpen when an existing tab is reopened with the flag", () => {
      const id = store.getState().openTab({ path: "new.md" });
      expect(store.getState().tabs[id].renameOnOpen).toBeUndefined();
      store
        .getState()
        .navigateActiveTab({ path: "new.md", renameOnOpen: true });
      expect(store.getState().tabs[id].renameOnOpen).toBe(true);
    });

    it("re-finds a moved tab by path and keeps its original id (stranding guard)", () => {
      const id1 = store.getState().openTab({ path: "docs/old.md" });
      store
        .getState()
        .updateTabPaths([{ from: "docs/old.md", to: "docs/new.md" }]);
      expect(store.getState().tabs[id1].path).toBe("docs/new.md");

      const id2 = store.getState().navigateActiveTab({ path: "docs/new.md" });
      expect(id2).toBe(id1);
      expect(Object.keys(store.getState().tabs)).toHaveLength(1);
    });
  });

  describe("activateTab", () => {
    it("no-ops for an unknown id", () => {
      store.getState().activateTab("nope");
      expect(activeGroup(store)?.activeTabId).toBe(null);
    });

    it("sets activeTabId for an open tab", () => {
      const id = store.getState().openTab({ path: "a.md" });
      expect(activeGroup(store)?.activeTabId).toBe(id);
    });

    it("no-ops when the tab is already active", () => {
      const id = store.getState().openTab({ path: "a.md" });
      store.getState().activateTab(id);
      expect(activeGroup(store)?.activeTabId).toBe(id);
    });

    it("no-ops for a tab no longer in the pane", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const b = store.getState().openTab({ path: "b.md" });
      store.getState().closeTab(a);
      store.getState().activateTab(a);
      expect(activeGroup(store)?.activeTabId).toBe(b);
    });
  });

  describe("closeTab", () => {
    it("preserves a dirty tab when force is false", () => {
      const id = store.getState().openTab({ path: "a.md" });
      store.getState().markTabDirty(id, true);
      store.getState().closeTab(id, { force: false });
      expect(store.getState().tabs[id]).toBeDefined();
    });

    it("closes a dirty tab when force is true (the default)", () => {
      const id = store.getState().openTab({ path: "a.md" });
      store.getState().markTabDirty(id, true);
      store.getState().closeTab(id);
      expect(store.getState().tabs[id]).toBeUndefined();
    });

    it("repoints activeTabId to the remaining tab after close", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const b = store.getState().openTab({ path: "b.md" });
      store.getState().activateTab(b);
      store.getState().closeTab(b);
      expect(store.getState().tabs[b]).toBeUndefined();
      expect(activeGroup(store)?.activeTabId).toBe(a);
    });

    it("replaces the last tab with an empty placeholder", () => {
      const id = store.getState().openTab({ path: "a.md" });
      store.getState().closeTab(id);

      const tabs = Object.values(store.getState().tabs);
      expect(tabs).toHaveLength(1);
      expect(tabs[0].viewType).toBe("empty");
      expect(activeGroup(store)?.tabIds).toEqual([tabs[0].id]);
      expect(activeGroup(store)?.activeTabId).toBe(tabs[0].id);
    });

    it("selects the next tab to the right when closing the active middle tab", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const b = store.getState().openTab({ path: "b.md" });
      const c = store.getState().openTab({ path: "c.md" });
      store.getState().activateTab(b);
      store.getState().closeTab(b);
      expect(activeGroup(store)?.tabIds).toEqual([a, c]);
      expect(activeGroup(store)?.activeTabId).toBe(c);
    });

    it("selects the previous tab when closing the active last tab", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const b = store.getState().openTab({ path: "b.md" });
      store.getState().activateTab(b);
      store.getState().closeTab(b);
      expect(activeGroup(store)?.activeTabId).toBe(a);
    });
  });

  describe("closeOtherTabs", () => {
    it("keeps only the target tab and activates it", () => {
      store.getState().openTab({ path: "a.md" });
      const b = store.getState().openTab({ path: "b.md" });
      store.getState().openTab({ path: "c.md" });
      store.getState().closeOtherTabs(b);
      expect(Object.keys(store.getState().tabs)).toEqual([b]);
      expect(activeGroup(store)?.activeTabId).toBe(b);
    });
  });

  describe("closeTabsToRight", () => {
    it("closes every tab after the target index", () => {
      const a = store.getState().openTab({ path: "a.md" });
      store.getState().openTab({ path: "b.md" });
      store.getState().openTab({ path: "c.md" });
      store.getState().closeTabsToRight(a);
      expect(Object.keys(store.getState().tabs)).toEqual([a]);
      expect(activeGroup(store)?.activeTabId).toBe(a);
    });
  });

  describe("markTabDirty", () => {
    it("flips dirty state", () => {
      const id = store.getState().openTab({ path: "a.md" });
      store.getState().markTabDirty(id, true);
      expect(store.getState().tabs[id].isDirty).toBe(true);
      store.getState().markTabDirty(id, false);
      expect(store.getState().tabs[id].isDirty).toBe(false);
    });

    it("synchronizes dirty state across tabs sharing the same path (ADR-066)", () => {
      const id1 = store.getState().openTab({ path: "shared.md" });
      store.getState().splitActivePane("vertical");
      const tabs = store.getState().tabs;
      const matching = Object.values(tabs).filter(
        (t) => t.path === "shared.md",
      );
      expect(matching.length).toBe(2);

      store.getState().markTabDirty(id1, true);
      expect(store.getState().tabs[matching[0].id].isDirty).toBe(true);
      expect(store.getState().tabs[matching[1].id].isDirty).toBe(true);

      store.getState().markTabDirty(matching[1].id, false);
      expect(store.getState().tabs[matching[0].id].isDirty).toBe(false);
      expect(store.getState().tabs[matching[1].id].isDirty).toBe(false);
    });
  });

  describe("setTabTitle", () => {
    it("updates the title and bumps persistVersion", () => {
      const id = store.getState().openTab({ path: "a.md" });
      const v0 = store.getState().persistVersion;
      store.getState().setTabTitle(id, "Renamed");
      expect(store.getState().tabs[id].title).toBe("Renamed");
      expect(store.getState().persistVersion).toBe(v0 + 1);
    });

    it("is a no-op when the title is unchanged", () => {
      const id = store.getState().openTab({ path: "a.md" });
      store.getState().setTabTitle(id, "a");
      const v1 = store.getState().persistVersion;
      store.getState().setTabTitle(id, "a");
      expect(store.getState().persistVersion).toBe(v1);
    });
  });

  describe("pin / unpin / togglePinTab", () => {
    it("pins, unpins, and toggles", () => {
      const id = store.getState().openTab({ path: "a.md" });
      store.getState().pinTab(id);
      expect(store.getState().tabs[id].isPinned).toBe(true);
      store.getState().unpinTab(id);
      expect(store.getState().tabs[id].isPinned).toBe(false);
      store.getState().togglePinTab(id);
      expect(store.getState().tabs[id].isPinned).toBe(true);
      store.getState().togglePinTab(id);
      expect(store.getState().tabs[id].isPinned).toBe(false);
    });
  });

  describe("moveTabWithinPane", () => {
    it("reorders tabIds and ignores invalid / no-op moves", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const b = store.getState().openTab({ path: "b.md" });
      const c = store.getState().openTab({ path: "c.md" });
      store.getState().moveTabWithinPane(0, 2);
      expect(activeGroup(store)?.tabIds).toEqual([b, c, a]);
      store.getState().moveTabWithinPane(0, 0);
      expect(activeGroup(store)?.tabIds).toEqual([b, c, a]);
      store.getState().moveTabWithinPane(-1, 1);
      expect(activeGroup(store)?.tabIds).toEqual([b, c, a]);
      store.getState().moveTabWithinPane(0, 99);
      expect(activeGroup(store)?.tabIds).toEqual([b, c, a]);
    });
  });

  describe("updateTabPaths", () => {
    it("repoints path + title while preserving the tab id and bumps version", () => {
      const id = store.getState().openTab({ path: "docs/old.md" });
      const v0 = store.getState().persistVersion;
      store
        .getState()
        .updateTabPaths([{ from: "docs/old.md", to: "docs/new.md" }]);
      expect(store.getState().tabs[id].path).toBe("docs/new.md");
      expect(store.getState().tabs[id].title).toBe("new");
      expect(store.getState().tabs[id].id).toBe(id);
      expect(store.getState().persistVersion).toBe(v0 + 1);
    });

    it("is a no-op (no version bump) when nothing matches", () => {
      store.getState().openTab({ path: "docs/old.md" });
      const v1 = store.getState().persistVersion;
      store.getState().updateTabPaths([{ from: "nope.md", to: "x.md" }]);
      expect(store.getState().persistVersion).toBe(v1);
    });
  });

  describe("reset", () => {
    it("returns to a single empty tab", () => {
      store.getState().openTab({ path: "a.md" });
      store.getState().reset();
      const tabs = Object.values(store.getState().tabs);
      expect(tabs).toHaveLength(1);
      expect(tabs[0].viewType).toBe("empty");
      expect(activeGroup(store)?.tabIds).toEqual([tabs[0].id]);
      expect(activeGroup(store)?.activeTabId).toBe(tabs[0].id);
    });
  });

  describe("applyLayoutPreset", () => {
    it("applies split layout and reorganizes the tree into 2 panes", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const b = store.getState().openTab({ path: "b.md" });
      expect(store.getState().root.type).toBe("leaf");

      store.getState().applyLayoutPreset("split");

      expect(store.getState().root.type).toBe("split");
      expect(store.getState().tabs[a]).toBeDefined();
      expect(store.getState().tabs[b]).toBeDefined();
    });

    it("applies writing layout, collapsing docks and keeping 1 central pane", () => {
      const a = store.getState().openTab({ path: "a.md" });
      const b = store.getState().openTab({ path: "b.md" });
      store.getState().splitActivePane("vertical");

      store.getState().applyLayoutPreset("writing");

      expect(store.getState().root.type).toBe("leaf");
      expect(store.getState().tabs[a]).toBeDefined();
      expect(store.getState().tabs[b]).toBeDefined();
    });
  });
});
