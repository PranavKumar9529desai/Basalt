import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TabId } from "../../types";
import { collectLeaves, findLeaf, findLeafByTab } from "../../lib/layoutTree";
import { createTestStore, type TestStore } from "./testUtils";

vi.mock("@workspace/views", () => ({
  viewRegistry: { viewTypeForPath: () => "markdown" },
  viewStateRegistry: {
    harvest: () => undefined,
    register: () => ({ dispose: () => {} }),
  },
}));

describe("openClose slice", () => {
  let store: TestStore;
  beforeEach(() => {
    store = createTestStore();
  });

  it("closing the last tab of a pane closes the pane itself", () => {
    const a = store.getState().openTab({ path: "a.md" });
    store.getState().splitActivePane("vertical");
    const leaves = collectLeaves(store.getState().root);
    expect(leaves).toHaveLength(2);

    // Left pane holds [a], right pane holds the clone. Close the only tab
    // of the left pane -> the pane itself closes and the tree unwraps.
    store.getState().activatePane(leaves[0].id);
    store.getState().closeTab(a);

    expect(store.getState().root.type).toBe("leaf");
  });

  it("closing the clone tab of a split pane closes the clone pane itself", () => {
    store.getState().openTab({ path: "a.md" });
    store.getState().splitActivePane("vertical");
    const leaves = collectLeaves(store.getState().root);
    expect(leaves).toHaveLength(2);

    const cloneId = leaves[1].tabGroup.tabIds[0];
    store.getState().markTabDirty(cloneId, true);
    // Closing dirty tab with default force: true closes it and unwraps split
    store.getState().closeTab(cloneId, { force: true });

    expect(store.getState().root.type).toBe("leaf");
    expect(collectLeaves(store.getState().root)).toHaveLength(1);
  });

  it("openView attaches a view tab to the active leaf and activates it", () => {
    store.getState().openTab({ path: "a.md" });
    const graphId = store.getState().openView("graph", { title: "Graph" });

    expect(store.getState().tabs[graphId]).toMatchObject({
      id: graphId,
      path: "view://graph",
      title: "Graph",
      viewType: "graph",
    });

    const leaf = findLeaf(store.getState().root, store.getState().activePaneId);
    expect(leaf?.tabGroup.tabIds).toContain(graphId);
    expect(leaf?.tabGroup.activeTabId).toBe(graphId);
  });

  it("openView is idempotent: reopening activates the existing tab, no duplicate", () => {
    const noteId = store.getState().openTab({ path: "a.md" });
    const graphId = store.getState().openView("graph", { title: "Graph" });

    const count = (ids: TabId[]) => ids.filter((id) => id === graphId).length;

    const first = findLeaf(
      store.getState().root,
      store.getState().activePaneId,
    );
    expect(count(first?.tabGroup.tabIds ?? [])).toBe(1);

    // Switch back to the note, then reopen the graph — must not duplicate.
    store.getState().activateTab(noteId);
    expect(store.getState().openView("graph", { title: "Graph" })).toBe(
      graphId,
    );

    const second = findLeaf(
      store.getState().root,
      store.getState().activePaneId,
    );
    expect(count(second?.tabGroup.tabIds ?? [])).toBe(1);
    expect(second?.tabGroup.activeTabId).toBe(graphId);
  });

  it("openView lands in the ACTIVE pane after a split (deep leaf)", () => {
    store.getState().openTab({ path: "a.md" });
    store.getState().splitActivePane("vertical");
    collectLeaves(store.getState().root); // [clone pane] is active now

    const graphId = store.getState().openView("graph", { title: "Graph" });

    const target = findLeaf(
      store.getState().root,
      store.getState().activePaneId,
    );
    expect(target?.tabGroup.tabIds).toContain(graphId);
    expect(target?.tabGroup.activeTabId).toBe(graphId);
  });

  it("openView self-heals a mid-session orphaned graph tab (in tabs, no pane)", () => {
    store.getState().openTab({ path: "a.md" });

    // Simulate corruption at runtime: graph tab lives in `tabs` but refers to
    // no leaf. Before the fix openView found it and activateTab no-oped.
    store.setState((s) => ({
      tabs: {
        ...s.tabs,
        "tab:view://graph": {
          id: "tab:view://graph",
          path: "view://graph",
          title: "Graph",
          viewType: "graph",
          viewMode: "edit",
          isPinned: true,
          isDirty: false,
          createdAt: 1,
          lastAccessedAt: 1,
        },
      },
    }));
    expect(findLeafByTab(store.getState().root, "tab:view://graph")).toBeNull();

    const openedId = store.getState().openView("graph", { title: "Graph" });

    expect(store.getState().tabs["tab:view://graph"]).toBeUndefined();
    const leaf = findLeaf(store.getState().root, store.getState().activePaneId);
    expect(leaf?.tabGroup.tabIds).toContain(openedId);
    expect(leaf?.tabGroup.activeTabId).toBe(openedId);
  });

  it("open actions fall back to the first leaf and repair a stale activePaneId", () => {
    store.getState().openTab({ path: "a.md" });

    // Corrupt activePaneId to a pane that doesn't exist in the tree.
    store.setState({ activePaneId: "pane-ghost" });

    const id = store.getState().openTab({ path: "b.md" });

    const leaf = findLeaf(store.getState().root, store.getState().activePaneId);
    expect(leaf).not.toBeNull();
    expect(store.getState().activePaneId).toBe(leaf?.id);
    expect(leaf?.tabGroup.tabIds).toContain(id);
    expect(leaf?.tabGroup.activeTabId).toBe(id);
  });

  it("navigateActiveTab reconciles and activates an existing tab in one store update", () => {
    const a = store.getState().openTab({ path: "a.md", title: "A" });
    const b = store.getState().openTab({ path: "b.md", title: "B" });
    store.getState().activateTab(b);

    let updates = 0;
    const unsubscribe = store.subscribe(() => {
      updates += 1;
    });
    const id = store.getState().navigateActiveTab({
      path: "a.md",
      title: "A",
      line: 7,
    });
    unsubscribe();

    expect(id).toBe(a);
    expect(updates).toBe(1);
    expect(store.getState().tabRuntime[a]?.line).toBe(7);
    const leaf = findLeafByTab(store.getState().root, a);
    expect(leaf?.tabGroup.activeTabId).toBe(a);
    expect(store.getState().activePaneId).toBe(leaf?.id);
  });
});
