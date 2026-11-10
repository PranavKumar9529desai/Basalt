import { describe, expect, it } from "vitest";
import { useTabsStore } from "../store";
import { isRestorableTabSnapshot } from "./snapshotShape";

/**
 * These shapes are the ones hydration cannot survive: it spreads each leaf's
 * `tabGroup`, calls `group.tabIds.filter`, and maps `node.children`. Anything
 * accepted here reaches the store; anything rejected falls back to defaults
 * instead of throwing inside the route loader.
 */

const validTab = {
  id: "t1",
  path: "notes/a.md",
  title: "a",
  viewType: "markdown",
  isPinned: false,
  isPreview: false,
  isDirty: false,
  createdAt: 0,
  lastAccessedAt: 0,
};

const leaf = {
  id: "pane-1",
  type: "leaf",
  tabGroup: {
    id: "group-1",
    tabIds: ["t1"],
    activeTabId: "t1",
    previewTabId: null,
  },
};

describe("isRestorableTabSnapshot", () => {
  it("accepts a snapshot the store itself produced", () => {
    useTabsStore.getState().reset();
    useTabsStore.setState({
      tabs: {
        t1: {
          ...validTab,
          viewMode: "edit",
          history: [],
          historyIndex: 0,
        } as never,
      },
      root: leaf as never,
      activePaneId: "pane-1",
    });
    const snapshot = useTabsStore.getState().toWorkspaceSnapshot();
    expect(snapshot.version).toBe(2);
    expect(isRestorableTabSnapshot(snapshot)).toBe(true);
  });

  it("rejects a v2 root that is not a layout node", () => {
    expect(
      isRestorableTabSnapshot({ version: 2, root: 5, tabs: [] }),
    ).toBe(false);
    expect(
      isRestorableTabSnapshot({ version: 2, root: {}, tabs: [] }),
    ).toBe(false);
  });

  it("rejects a leaf whose tab group has no tab id list", () => {
    expect(
      isRestorableTabSnapshot({
        version: 2,
        root: { id: "pane-1", type: "leaf", tabGroup: {} },
        tabs: [validTab],
      }),
    ).toBe(false);
  });

  it("rejects a split without children", () => {
    expect(
      isRestorableTabSnapshot({
        version: 2,
        root: { id: "pane-1", type: "split", orientation: "horizontal" },
        tabs: [],
      }),
    ).toBe(false);
  });

  it("rejects a v2 snapshot whose tab list is not an array", () => {
    expect(
      isRestorableTabSnapshot({ version: 2, root: leaf, tabs: null }),
    ).toBe(false);
  });

  it("rejects a tab row without a path", () => {
    expect(
      isRestorableTabSnapshot({
        version: 2,
        root: leaf,
        tabs: [{ ...validTab, path: undefined }],
      }),
    ).toBe(false);
  });

  it("accepts a nested tree of valid nodes", () => {
    expect(
      isRestorableTabSnapshot({
        version: 2,
        root: {
          id: "split-1",
          type: "split",
          orientation: "vertical",
          children: [leaf, { ...leaf, id: "pane-2" }],
        },
        tabs: [validTab],
        activePaneId: "pane-1",
      }),
    ).toBe(true);
  });

  it("accepts v1 panes and rejects a non-array pane field", () => {
    expect(isRestorableTabSnapshot({ version: 1, panes: [], tabs: [] })).toBe(true);
    expect(isRestorableTabSnapshot({ version: 1, panes: {}, tabs: [] })).toBe(false);
    expect(isRestorableTabSnapshot({ version: 1, tabs: [] })).toBe(false);
  });

  // Hydration maps `tabs` before it branches on version, so a v1 record with a
  // missing list threw exactly like the v2 cases.
  it("rejects either version when the tab list is not an array", () => {
    expect(
      isRestorableTabSnapshot({ version: 1, panes: [], tabs: null }),
    ).toBe(false);
  });

  it("rejects a dock side hydration would fail to iterate", () => {
    const valid = {
      version: 2,
      root: leaf,
      tabs: [validTab],
    };
    expect(
      isRestorableTabSnapshot({
        ...valid,
        docks: { left: { collapsed: false, width: 240 } },
      }),
    ).toBe(false);
    expect(
      isRestorableTabSnapshot({
        ...valid,
        docks: {
          left: {
            collapsed: false,
            width: 240,
            groups: [{ id: "g", tabIds: ["t"], activeTabId: "t" }],
            tabs: {},
          },
          right: undefined,
        },
      }),
    ).toBe(true);
  });

  it("rejects unknown and absent versions", () => {
    expect(isRestorableTabSnapshot(undefined)).toBe(false);
    expect(isRestorableTabSnapshot({ version: 3, root: leaf, tabs: [] })).toBe(false);
  });
});
