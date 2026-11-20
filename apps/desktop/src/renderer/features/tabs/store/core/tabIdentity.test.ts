import { beforeEach, describe, expect, it, vi } from "vitest";

import { collectLeaves } from "../../lib/layoutTree";
import { createTestStore, type TestStore } from "./testUtils";

vi.mock("@workspace/views", () => ({
  viewRegistry: { viewTypeForPath: () => "markdown" },
  viewStateRegistry: { harvest: () => undefined, register: () => ({ dispose: () => {} }) },
}));

/**
 * The store's identity invariants. Ids are opaque handles that survive a
 * rename; paths are the only join key for an open. A tab that moves must not
 * be reachable from its old path, and every id a pane references must name a
 * record that names itself back.
 */
function assertIdentities(store: TestStore): void {
  const state = store.getState();
  for (const [id, tab] of Object.entries(state.tabs)) {
    expect(tab.id).toBe(id);
  }
  const referenced = new Set<string>();
  for (const leaf of collectLeaves(state.root)) {
    const { tabIds, activeTabId } = leaf.tabGroup;
    for (const id of tabIds) {
      expect(state.tabs[id]).toBeDefined();
      expect(referenced.has(id)).toBe(false);
      referenced.add(id);
    }
    if (activeTabId) expect(tabIds).toContain(activeTabId);
  }
  expect(referenced.size).toBe(Object.keys(state.tabs).length);
}

describe("tab identity", () => {
  let store: TestStore;
  beforeEach(() => {
    store = createTestStore();
  });

  it("opens the new note when its path was recycled from a renamed tab", () => {
    const oldId = store.getState().openTab({ path: "Untitled 4.md" });
    // Rename: the tab keeps its id while its path moves (ADR-090).
    store.getState().updateTabPaths([
      { from: "Untitled 4.md", to: "new temp file.md" },
    ]);

    const newId = store.getState().openTab({ path: "Untitled 4.md" });

    expect(newId).not.toBe(oldId);
    expect(store.getState().tabs[newId]?.path).toBe("Untitled 4.md");
    expect(store.getState().tabs[newId]?.title).toBe("Untitled 4");
    expect(store.getState().tabs[oldId]?.path).toBe("new temp file.md");
    // The moved tab's history must not resurrect the dead path either.
    expect(store.getState().tabs[oldId]?.history?.at(-1)?.path).toBe(
      "new temp file.md",
    );
    expect(Object.keys(store.getState().tabs)).toHaveLength(2);
    assertIdentities(store);
  });

  it("opens a pinned note at a recycled path as its own tab", () => {
    const oldId = store.getState().openTab({ path: "Untitled 4.md" });
    store.getState().updateTabPaths([
      { from: "Untitled 4.md", to: "new temp file.md" },
    ]);

    const newId = store.getState().openTab({ path: "Untitled 4.md" });

    expect(newId).not.toBe(oldId);
    expect(store.getState().tabs[newId]?.path).toBe("Untitled 4.md");
    expect(store.getState().tabs[oldId]?.path).toBe("new temp file.md");
    assertIdentities(store);
  });

  it("keeps the moved tab when its old path is reopened", () => {
    const keepId = store.getState().openTab({ path: "keep.md" });
    const oldId = store.getState().openTab({ path: "Untitled 4.md" });
    store.getState().updateTabPaths([
      { from: "Untitled 4.md", to: "new temp file.md" },
    ]);

    const newId = store.getState().openTab({ path: "Untitled 4.md" });

    expect(newId).not.toBe(oldId);
    expect(store.getState().tabs[oldId]?.path).toBe("new temp file.md");
    expect(store.getState().tabs[newId]?.path).toBe("Untitled 4.md");
    const leaf = collectLeaves(store.getState().root)[0];
    expect(leaf.tabGroup.tabIds).toEqual([keepId, oldId, newId]);
    assertIdentities(store);
  });

  it("holds across a split, where two tabs legally share one path", () => {
    store.getState().openTab({ path: "a.md" });
    store.getState().splitActivePane("vertical");
    assertIdentities(store);
  });
});
