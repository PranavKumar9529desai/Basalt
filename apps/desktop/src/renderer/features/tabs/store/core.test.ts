import { create, type StoreApi, type UseBoundStore } from "zustand";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TabId, TabModel } from "../types";
import type { TabsState } from "./types";

import { createCoreSlice } from "./core";
import { createPersistenceSlice } from "./persistence";
import { createLeaf, findLeaf } from "../lib/layoutTree";

vi.mock("@workspace/views", () => ({
  viewRegistry: { viewTypeForPath: () => "markdown" },
  viewStateRegistry: { harvest: () => undefined, register: () => ({ dispose: () => {} }) },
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

  describe("openInPreview", () => {
    it("creates a preview tab with the path-derived id and correct shape", () => {
      const id = store.getState().openInPreview({ path: "docs/intro.md" });
      expect(id).toBe("tab:docs/intro.md");
      const tab = store.getState().tabs[id];
      expect(tab).toMatchObject({
        id,
        path: "docs/intro.md",
        title: "intro",
        viewType: "markdown",
        isPreview: true,
        isDirty: false,
      });
      expect(activeGroup(store)?.previewTabId).toBe(id);
      expect(activeGroup(store)?.activeTabId).toBe(id);
    });

    it("uses an explicit title when provided", () => {
      const id = store
        .getState()
        .openInPreview({ path: "docs/intro.md", title: "Introduction" });
      expect(store.getState().tabs[id].title).toBe("Introduction");
    });

    it("carries the transient renameOnOpen flag set by note creation", () => {
      const id = store.getState().openPinned({
        path: "dir/new.md",
        renameOnOpen: true,
      });
      expect(store.getState().tabs[id].renameOnOpen).toBe(true);
    });

    it("re-applies renameOnOpen when an existing tab is reopened with the flag", () => {
      const id = store.getState().openPinned({ path: "new.md" });
      expect(store.getState().tabs[id].renameOnOpen).toBeUndefined();
      store.getState().openPinned({ path: "new.md", renameOnOpen: true });
      expect(store.getState().tabs[id].renameOnOpen).toBe(true);
    });

    it("replaces a non-dirty preview tab instead of duplicating", () => {
      store.getState().openInPreview({ path: "a.md" });
      store.getState().openInPreview({ path: "b.md" });
      expect(Object.keys(store.getState().tabs)).toHaveLength(1);
      expect(Object.values(store.getState().tabs)[0].path).toBe("b.md");
    });

    it("replaces a preview tab in-place preserving its position in tabIds", () => {
      const p1 = store.getState().openPinned({ path: "pin1.md" });
      store.getState().openInPreview({ path: "prev1.md" });
      const p2 = store.getState().openPinned({ path: "pin2.md" });
      expect(activeGroup(store)?.tabIds).toEqual([p1, "tab:prev1.md", p2]);

      store.getState().openInPreview({ path: "prev2.md" });
      expect(activeGroup(store)?.tabIds).toEqual([p1, "tab:prev2.md", p2]);
      expect(activeGroup(store)?.previewTabId).toBe("tab:prev2.md");
    });

    it("promotes a dirty preview tab to pinned rather than discarding it", () => {
      const id1 = store.getState().openInPreview({ path: "a.md" });
      store.getState().markTabDirty(id1, true);
      store.getState().openInPreview({ path: "b.md" });
      const ids = Object.keys(store.getState().tabs);
      expect(ids).toHaveLength(2);
      expect(store.getState().tabs[id1].isPinned).toBe(true);
      expect(store.getState().tabs[id1].isPreview).toBe(false);
      const preview = Object.values(store.getState().tabs).find(
        (t) => t.isPreview,
      );
      expect(preview?.path).toBe("b.md");
    });

    it("is idempotent for an already-open path (no duplicate tab)", () => {
      const id1 = store.getState().openInPreview({ path: "a.md" });
      const id2 = store.getState().openInPreview({ path: "a.md" });
      expect(id2).toBe(id1);
      expect(Object.keys(store.getState().tabs)).toHaveLength(1);
    });

    it("reconciles a stale viewType when the index lands after first open", () => {
      const id = store
        .getState()
        .openInPreview({ path: "scene.excalidraw.md", viewType: "markdown" });
      expect(store.getState().tabs[id].viewType).toBe("markdown");
      const id2 = store
        .getState()
        .openInPreview({ path: "scene.excalidraw.md", viewType: "drawing" });
      expect(id2).toBe(id);
      expect(store.getState().tabs[id].viewType).toBe("drawing");
    });

    it("reconciles a stale viewType on pinned reopen", () => {
      const id = store
        .getState()
        .openPinned({ path: "board.canvas", viewType: "markdown" });
      const id2 = store
        .getState()
        .openPinned({ path: "board.canvas", viewType: "canvas" });
      expect(id2).toBe(id);
      expect(store.getState().tabs[id].viewType).toBe("canvas");
    });

    it("re-finds a moved tab by path and keeps its original id (stranding guard)", () => {
      const id1 = store.getState().openInPreview({ path: "docs/old.md" });
      store
        .getState()
        .updateTabPaths([{ from: "docs/old.md", to: "docs/new.md" }]);
      expect(store.getState().tabs[id1].path).toBe("docs/new.md");

      // Opening the note at its new path must resolve to the SAME tab id,
      // not create a second `tab:docs/new.md`.
      const id2 = store.getState().openInPreview({ path: "docs/new.md" });
      expect(id2).toBe(id1);
      expect(Object.keys(store.getState().tabs)).toHaveLength(1);
    });

    it("does not change activeTabId when activate is false", () => {
      const id = store
        .getState()
        .openInPreview({ path: "a.md" }, { activate: false });
      expect(activeGroup(store)?.activeTabId).toBe(null);
      expect(activeGroup(store)?.previewTabId).toBe(id);
    });
  });

  describe("openPinned", () => {
    it("creates a pinned, non-preview tab", () => {
      const id = store.getState().openPinned({ path: "a.md" });
      const tab = store.getState().tabs[id];
      expect(tab.isPinned).toBe(true);
      expect(tab.isPreview).toBe(false);
      expect(activeGroup(store)?.activeTabId).toBe(id);
      expect(activeGroup(store)?.previewTabId).toBe(null);
    });

    it("promotes an existing tab to pinned instead of duplicating", () => {
      const id = store.getState().openInPreview({ path: "a.md" });
      store.getState().openPinned({ path: "a.md" });
      expect(store.getState().tabs[id].isPinned).toBe(true);
      expect(store.getState().tabs[id].isPreview).toBe(false);
      expect(Object.keys(store.getState().tabs)).toHaveLength(1);
    });
  });

  describe("activateTab", () => {
    it("no-ops for an unknown id", () => {
      store.getState().activateTab("nope");
      expect(activeGroup(store)?.activeTabId).toBe(null);
    });

    it("sets activeTabId for an open tab", () => {
      const id = store.getState().openInPreview({ path: "a.md" });
      expect(activeGroup(store)?.activeTabId).toBe(id);
    });

    it("no-ops when the tab is already active", () => {
      const id = store.getState().openInPreview({ path: "a.md" });
      store.getState().activateTab(id);
      expect(activeGroup(store)?.activeTabId).toBe(id);
    });

    it("no-ops for a tab no longer in the pane", () => {
      const a = store.getState().openPinned({ path: "a.md" });
      const b = store.getState().openPinned({ path: "b.md" });
      store.getState().closeTab(a);
      store.getState().activateTab(a);
      expect(activeGroup(store)?.activeTabId).toBe(b);
    });
  });

  describe("closeTab", () => {
    it("preserves a dirty tab when force is false", () => {
      const id = store.getState().openInPreview({ path: "a.md" });
      store.getState().markTabDirty(id, true);
      store.getState().closeTab(id, { force: false });
      expect(store.getState().tabs[id]).toBeDefined();
    });

    it("closes a dirty tab when force is true (the default)", () => {
      const id = store.getState().openInPreview({ path: "a.md" });
      store.getState().markTabDirty(id, true);
      store.getState().closeTab(id);
      expect(store.getState().tabs[id]).toBeUndefined();
    });

    it("repoints activeTabId to the remaining tab after close", () => {
      const a = store.getState().openPinned({ path: "a.md" });
      const b = store.getState().openInPreview({ path: "b.md" });
      store.getState().activateTab(b);
      store.getState().closeTab(b);
      expect(store.getState().tabs[b]).toBeUndefined();
      expect(activeGroup(store)?.activeTabId).toBe(a);
    });

    it("selects the next tab to the right when closing the active middle tab", () => {
      const a = store.getState().openPinned({ path: "a.md" });
      const b = store.getState().openPinned({ path: "b.md" });
      const c = store.getState().openPinned({ path: "c.md" });
      store.getState().activateTab(b);
      store.getState().closeTab(b);
      expect(activeGroup(store)?.tabIds).toEqual([a, c]);
      expect(activeGroup(store)?.activeTabId).toBe(c);
    });

    it("selects the previous tab when closing the active last tab", () => {
      const a = store.getState().openPinned({ path: "a.md" });
      const b = store.getState().openPinned({ path: "b.md" });
      store.getState().activateTab(b);
      store.getState().closeTab(b);
      expect(activeGroup(store)?.activeTabId).toBe(a);
    });
  });

  describe("closeOtherTabs", () => {
    it("keeps only the target tab and activates it", () => {
      store.getState().openPinned({ path: "a.md" });
      const b = store.getState().openPinned({ path: "b.md" });
      store.getState().openPinned({ path: "c.md" });
      store.getState().closeOtherTabs(b);
      expect(Object.keys(store.getState().tabs)).toEqual([b]);
      expect(activeGroup(store)?.activeTabId).toBe(b);
    });
  });

  describe("closeTabsToRight", () => {
    it("closes every tab after the target index", () => {
      const a = store.getState().openPinned({ path: "a.md" });
      store.getState().openPinned({ path: "b.md" });
      store.getState().openPinned({ path: "c.md" });
      store.getState().closeTabsToRight(a);
      expect(Object.keys(store.getState().tabs)).toEqual([a]);
      expect(activeGroup(store)?.activeTabId).toBe(a);
    });
  });

  describe("markTabDirty", () => {
    it("flips dirty state", () => {
      const id = store.getState().openInPreview({ path: "a.md" });
      store.getState().markTabDirty(id, true);
      expect(store.getState().tabs[id].isDirty).toBe(true);
      store.getState().markTabDirty(id, false);
      expect(store.getState().tabs[id].isDirty).toBe(false);
    });

    it("synchronizes dirty state across tabs sharing the same path (ADR-066)", () => {
      const id1 = store.getState().openPinned({ path: "shared.md" });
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
      const id = store.getState().openInPreview({ path: "a.md" });
      const v0 = store.getState().persistVersion;
      store.getState().setTabTitle(id, "Renamed");
      expect(store.getState().tabs[id].title).toBe("Renamed");
      expect(store.getState().persistVersion).toBe(v0 + 1);
    });

    it("is a no-op when the title is unchanged", () => {
      const id = store.getState().openInPreview({ path: "a.md" });
      store.getState().setTabTitle(id, "a");
      const v1 = store.getState().persistVersion;
      store.getState().setTabTitle(id, "a");
      expect(store.getState().persistVersion).toBe(v1);
    });
  });

  describe("pin / unpin / togglePinTab", () => {
    it("pins, unpins, and toggles", () => {
      const id = store.getState().openInPreview({ path: "a.md" });
      store.getState().pinTab(id);
      expect(store.getState().tabs[id].isPinned).toBe(true);
      expect(store.getState().tabs[id].isPreview).toBe(false);
      expect(activeGroup(store)?.previewTabId).toBe(null);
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
      const a = store.getState().openPinned({ path: "a.md" });
      const b = store.getState().openPinned({ path: "b.md" });
      const c = store.getState().openPinned({ path: "c.md" });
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
      const id = store.getState().openInPreview({ path: "docs/old.md" });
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
      store.getState().openInPreview({ path: "docs/old.md" });
      const v1 = store.getState().persistVersion;
      store.getState().updateTabPaths([{ from: "nope.md", to: "x.md" }]);
      expect(store.getState().persistVersion).toBe(v1);
    });
  });

  describe("reset", () => {
    it("returns to the empty initial state", () => {
      store.getState().openPinned({ path: "a.md" });
      store.getState().reset();
      expect(Object.keys(store.getState().tabs)).toHaveLength(0);
      expect(activeGroup(store)?.tabIds).toEqual([]);
      store.getState().moveTabWithinPane(0, 99);
      expect(activeGroup(store)?.previewTabId).toBe(null);
    });
  });

  describe("applyLayoutPreset", () => {
    it("applies split layout and reorganizes the tree into 2 panes", () => {
      store.getState().openPinned({ path: "a.md" });
      store.getState().openPinned({ path: "b.md" });
      expect(store.getState().root.type).toBe("leaf");

      store.getState().applyLayoutPreset("split");

      expect(store.getState().root.type).toBe("split");
      expect(store.getState().tabs["tab:a.md"]).toBeDefined();
      expect(store.getState().tabs["tab:b.md"]).toBeDefined();
    });

    it("applies writing layout, collapsing docks and keeping 1 central pane", () => {
      store.getState().openPinned({ path: "a.md" });
      store.getState().openPinned({ path: "b.md" });
      store.getState().splitActivePane("vertical");

      store.getState().applyLayoutPreset("writing");

      expect(store.getState().root.type).toBe("leaf");
      expect(store.getState().tabs["tab:a.md"]).toBeDefined();
      expect(store.getState().tabs["tab:b.md"]).toBeDefined();
    });
  });
});
