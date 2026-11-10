import { beforeEach, describe, expect, it } from "vitest";

import { collectLeaves } from "./layoutTree";
import { useTabsStore } from "../store";
import { restoreTabWorkspace } from "./restoreWorkspace";

describe("restoreTabWorkspace", () => {
  beforeEach(() => {
    useTabsStore.getState().reset();
    useTabsStore.getState().reset();
  });

  it("restores a v2 (split-pane) snapshot", () => {
    const s = useTabsStore.getState();
    s.openPinned({ path: "a.md", viewType: "markdown" });
    s.splitActivePane("vertical");
    const snap = useTabsStore.getState().toWorkspaceSnapshot();
    expect(snap.version).toBe(2);

    useTabsStore.getState().reset();
    restoreTabWorkspace({ workspace: { version: 1, tabs: snap } });

    const root = useTabsStore.getState().root;
    expect(root.type).toBe("split");
    expect(collectLeaves(root)).toHaveLength(2);
  });

  it("leaves the store untouched for malformed v2 snapshots", () => {
    const before = useTabsStore.getState().root;
    restoreTabWorkspace({
      workspace: { version: 1, tabs: { version: 2 } as never },
    });
    expect(useTabsStore.getState().root.type).toBe(before.type);
  });

  // Shapes hydration cannot survive: it spreads the leaf's tabGroup, filters
  // `tabIds`, and maps `children`. Each of these threw before the shape check,
  // which failed the route loader and made the app unopenable.
  it.each([
    ["leaf without a tab group body", { id: "p1", type: "leaf", tabGroup: {} }],
    ["split without children", { id: "p1", type: "split", orientation: "horizontal" }],
    ["root that is not a node", 5],
    ["root that is an empty object", {}],
  ])("survives a snapshot with %s", (_label, root) => {
    useTabsStore.getState().reset();
    expect(() =>
      restoreTabWorkspace({
        workspace: {
          version: 1,
          tabs: { version: 2, root, tabs: [] } as never,
        },
      }),
    ).not.toThrow();
    expect(useTabsStore.getState().root.type).toBe("leaf");
  });

  it("survives a v2 snapshot whose tab list is not an array", () => {
    useTabsStore.getState().reset();
    expect(() =>
      restoreTabWorkspace({
        workspace: {
          version: 1,
          tabs: {
            version: 2,
            root: {
              id: "p1",
              type: "leaf",
              tabGroup: {
                id: "g1",
                tabIds: [],
                activeTabId: null,
                previewTabId: null,
              },
            },
            tabs: null,
          } as never,
        },
      }),
    ).not.toThrow();
  });
  it("builds default docks for both sides when the snapshot has none", () => {
    const snap = useTabsStore.getState().toWorkspaceSnapshot();
    restoreTabWorkspace({ workspace: { version: 1, tabs: snap } });
    const { docks } = useTabsStore.getState();
    expect(docks.left).toBeDefined();
    expect(docks.right).toBeDefined();
    expect(docks.right!.collapsed).toBe(true);
  });

  it("marks background tabs as isDeferred: true and active focused tab as false", () => {
    const snap = {
      version: 2 as const,
      root: {
        id: "p1",
        type: "leaf" as const,
        tabGroup: {
          id: "g1",
          tabIds: ["tab-1", "tab-2"],
          activeTabId: "tab-1",
          previewTabId: null,
        },
      },
      activePaneId: "p1",
      tabs: [
        {
          id: "tab-1",
          path: "notes/a.md",
          title: "A",
          viewType: "markdown",
          isPinned: false,
          isPreview: false,
          isDirty: false,
          createdAt: Date.now(),
          lastAccessedAt: Date.now(),
        },
        {
          id: "tab-2",
          path: "notes/b.md",
          title: "B",
          viewType: "markdown",
          isPinned: false,
          isPreview: false,
          isDirty: false,
          createdAt: Date.now(),
          lastAccessedAt: Date.now(),
        },
      ],
    };

    useTabsStore.getState().reset();
    restoreTabWorkspace({ workspace: { version: 1, tabs: snap } });

    const { tabs } = useTabsStore.getState();
    expect(tabs["tab-1"]?.isDeferred).toBe(false);
    expect(tabs["tab-2"]?.isDeferred).toBe(true);
  });

  it("marks active tabs in ALL visible split panes as isDeferred: false", () => {
    const snap = {
      version: 2 as const,
      root: {
        id: "split-1",
        type: "split" as const,
        orientation: "horizontal" as const,
        children: [
          {
            id: "p1",
            type: "leaf" as const,
            tabGroup: {
              id: "g1",
              tabIds: ["tab-1", "tab-2"],
              activeTabId: "tab-1",
              previewTabId: null,
            },
          },
          {
            id: "p2",
            type: "leaf" as const,
            tabGroup: {
              id: "g2",
              tabIds: ["tab-3", "tab-4"],
              activeTabId: "tab-3",
              previewTabId: null,
            },
          },
        ],
      },
      activePaneId: "p1",
      tabs: [
        { id: "tab-1", path: "a.md", title: "A", viewType: "markdown" },
        { id: "tab-2", path: "b.md", title: "B", viewType: "markdown" },
        { id: "tab-3", path: "c.md", title: "C", viewType: "markdown" },
        { id: "tab-4", path: "d.md", title: "D", viewType: "markdown" },
      ],
    };

    useTabsStore.getState().reset();
    restoreTabWorkspace({ workspace: { version: 1, tabs: snap as never } });

    const { tabs } = useTabsStore.getState();
    expect(tabs["tab-1"]?.isDeferred).toBe(false);
    expect(tabs["tab-2"]?.isDeferred).toBe(true);
    expect(tabs["tab-3"]?.isDeferred).toBe(false);
    expect(tabs["tab-4"]?.isDeferred).toBe(true);
  });
});
