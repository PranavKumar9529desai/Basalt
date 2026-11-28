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

  it("holds across a split, where two tabs legally share one path", () => {
    store.getState().openTab({ path: "a.md" });
    store.getState().splitActivePane("vertical");
    assertIdentities(store);
  });
});
