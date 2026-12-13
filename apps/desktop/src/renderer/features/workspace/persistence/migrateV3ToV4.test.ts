import { describe, expect, it } from "vitest";
import { migrateV3ToV4 } from "./migrateV3ToV4";
import type {
  SerializedSidedock,
  SerializedWorkspaceSplit,
  SerializedWorkspaceTabs,
} from "./schema";

const VAULT = "C:/vault";

function v3Fixture() {
  return {
    version: 3 as const,
    activePaneId: "pane-right",
    tabs: [
      {
        id: "t1",
        path: "notes\\a.md",
        title: "A",
        viewType: "markdown",
        viewMode: "edit",
        isPinned: true,
        createdAt: 11,
        history: [
          {
            path: "notes\\a.md",
            title: "A",
            viewType: "markdown",
            timestamp: 11,
          },
          {
            path: "notes\\b.md",
            title: "B",
            viewType: "markdown",
            timestamp: 12,
          },
        ],
        historyIndex: 1,
        viewState: {
          type: "markdown",
          scroll: { top: 10, anchorLine: 2, anchorOffset: 0 },
          localRoot: "notes\\a.md",
        },
      },
      {
        id: "t2",
        path: "notes/b.canvas",
        title: "Canvas",
        viewType: "canvas",
        isPinned: false,
        createdAt: 12,
      },
      {
        id: "t3",
        path: "C:\\vault\\notes\\c.md",
        title: "C",
        viewType: "markdown",
        isPinned: false,
        createdAt: 13,
      },
      {
        id: "t4",
        path: "view://graph",
        title: "Graph",
        viewType: "graph",
        isPinned: false,
        createdAt: 14,
      },
    ],
    root: {
      id: "pane-split",
      type: "split" as const,
      orientation: "horizontal" as const,
      size: 1,
      children: [
        {
          id: "pane-left",
          type: "leaf" as const,
          tabGroup: {
            id: "group-left",
            tabIds: ["t1", "t2"],
            activeTabId: "t2",
            isStacked: true,
          },
        },
        {
          id: "pane-right",
          type: "leaf" as const,
          size: 0.6,
          tabGroup: {
            id: "group-right",
            tabIds: ["t3", "t4"],
            activeTabId: "t3",
          },
        },
      ],
    },
    docks: {
      left: {
        collapsed: false,
        width: 320,
        groups: [
          {
            id: "dock-left",
            tabIds: ["dl1", "dl2"],
            activeTabId: "dl2",
            size: 0.4,
          },
          { id: "dock-left-2", tabIds: ["dl3"], activeTabId: "dl3", size: 0.6 },
        ],
        tabs: {
          dl1: { id: "dl1", viewType: "file-explorer", pinned: false },
          dl2: {
            id: "dl2",
            viewType: "backlinks",
            pinned: true,
            state: { filter: "open" },
          },
          dl3: {
            id: "dl3",
            viewType: "outline",
            pinned: false,
            state: "opaque",
          },
        },
      },
      right: {
        collapsed: true,
        width: 280,
        groups: [{ id: "dock-right", tabIds: ["dr1"], activeTabId: "dr1" }],
        tabs: {
          dr1: { id: "dr1", viewType: "calendar", pinned: false },
        },
      },
    },
    treeExpandedFolders: ["notes", "archive\\old", "folder://Docs\\Sub"],
  };
}

function mainSplit(snapshot: { main: unknown }): SerializedWorkspaceSplit {
  return snapshot.main as SerializedWorkspaceSplit;
}

function tabsNode(value: unknown): SerializedWorkspaceTabs {
  return value as SerializedWorkspaceTabs;
}

function sidedock(value: unknown): SerializedSidedock {
  return value as SerializedSidedock;
}

describe("migrateV3ToV4", () => {
  it("maps nested v3 splits, tabs, pins and stacked panes", () => {
    const result = migrateV3ToV4(v3Fixture(), { vaultPath: VAULT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const main = mainSplit(result.snapshot);
    expect(result.snapshot.version).toBe(4);
    expect(main).toMatchObject({
      id: "pane-split",
      type: "split",
      direction: "horizontal",
    });
    expect(main.dimension).toBe(1);
    expect(main.children).toHaveLength(2);

    const left = tabsNode(main.children[0]);
    expect(left).toMatchObject({
      id: "pane-left",
      type: "tabs",
      currentTab: 1,
      stacked: true,
    });
    expect(left.children.map((leaf) => leaf.id)).toEqual(["t1", "t2"]);
    expect(left.children[0]).toMatchObject({
      id: "t1",
      type: "leaf",
      pinned: true,
      state: {
        type: "markdown",
        state: {
          path: "notes/a.md",
          title: "A",
          viewMode: "edit",
          createdAt: 11,
          historyIndex: 1,
        },
      },
    });
    const t1State = left.children[0].state.state;
    expect(t1State.history).toEqual([
      { path: "notes/a.md", title: "A", viewType: "markdown", timestamp: 11 },
      { path: "notes/b.md", title: "B", viewType: "markdown", timestamp: 12 },
    ]);
    expect(t1State.viewState).toMatchObject({ localRoot: "notes/a.md" });
    expect(left.children[1]).toMatchObject({
      id: "t2",
      pinned: false,
      state: { type: "canvas", state: { path: "notes/b.canvas" } },
    });

    const right = tabsNode(main.children[1]);
    expect(right.dimension).toBe(0.6);
    expect(right.currentTab).toBe(0);
    expect(right.stacked).toBeUndefined();
    expect(right.children.map((leaf) => leaf.state.state.path)).toEqual([
      "notes/c.md",
      "view://graph",
    ]);
  });

  it("keeps the active leaf selection from the active pane", () => {
    const result = migrateV3ToV4(v3Fixture(), { vaultPath: VAULT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.active).toBe("t3");
  });

  it("maps populated left and right dock groups to vertical sidedocks", () => {
    const result = migrateV3ToV4(v3Fixture(), { vaultPath: VAULT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const left = sidedock(result.snapshot.left);
    expect(left).toMatchObject({
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: 320,
    });
    expect(left.children).toHaveLength(2);
    const first = tabsNode(left.children[0]);
    expect(first).toMatchObject({ id: "dock-left", currentTab: 1 });
    expect(first.dimension).toBe(0.4);
    expect(first.children.map((leaf) => leaf.id)).toEqual(["dl1", "dl2"]);
    expect(first.children[1]).toMatchObject({
      pinned: true,
      state: { type: "backlinks", state: { filter: "open" } },
    });
    const second = tabsNode(left.children[1]);
    expect(second.children[0]).toMatchObject({
      id: "dl3",
      state: { type: "outline", state: {} },
    });

    const right = sidedock(result.snapshot.right);
    expect(right).toMatchObject({
      id: "sidedock-right",
      collapsed: true,
      width: 280,
    });
    expect(tabsNode(right.children[0]).children[0].id).toBe("dr1");
  });

  it("carries the vault tree with canonical paths", () => {
    const result = migrateV3ToV4(v3Fixture(), { vaultPath: VAULT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.vaultTree?.expandedPaths).toEqual([
      "notes",
      "archive/old",
      "folder://Docs/Sub",
    ]);
  });

  it("defaults absent docks and keeps left open / right collapsed", () => {
    const fixture = {
      version: 3,
      activePaneId: "pane-1",
      tabs: [
        {
          id: "t1",
          path: "a.md",
          title: "a",
          viewType: "markdown",
          isPinned: false,
          createdAt: 1,
        },
      ],
      root: {
        id: "pane-1",
        type: "leaf",
        tabGroup: { id: "g1", tabIds: ["t1"], activeTabId: "t1" },
      },
    };
    const result = migrateV3ToV4(fixture);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.left).toMatchObject({
      collapsed: false,
      width: 300,
      children: [],
    });
    expect(result.snapshot.right).toMatchObject({
      collapsed: true,
      width: 300,
      children: [],
    });
  });

  it("accepts the outer workspace envelope and reads treeExpandedFolders", () => {
    const outer = {
      version: 1,
      tabs: {
        version: 3,
        activePaneId: null,
        tabs: [],
        root: { id: "pane-1", type: "tabs" },
      },
      treeExpandedFolders: ["docs\\api"],
    };
    // `root` is invalid for v3, so the migration reports a reason instead of throwing.
    const invalid = migrateV3ToV4(outer);
    expect(invalid.ok).toBe(false);

    outer.tabs.root = {
      id: "pane-1",
      type: "leaf",
      tabGroup: { id: "g1", tabIds: [], activeTabId: null },
    } as never;
    const result = migrateV3ToV4(outer);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.vaultTree?.expandedPaths).toEqual(["docs/api"]);
    expect(result.snapshot.active).toBeNull();
  });

  it("drops tab ids that have no tab row and repairs the active index", () => {
    const multi = v3Fixture();
    multi.root.children[0].tabGroup = {
      id: "group-left",
      tabIds: ["missing", "t1"],
      activeTabId: "missing",
      isStacked: false,
    };
    const result = migrateV3ToV4(multi, { vaultPath: VAULT });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const left = tabsNode(mainSplit(result.snapshot).children[0]);
    expect(left.children.map((leaf) => leaf.id)).toEqual(["t1"]);
    expect(left.currentTab).toBe(0);
    expect(left.stacked).toBeUndefined();
  });

  it("returns a reason for unknown versions and malformed roots", () => {
    expect(migrateV3ToV4({ version: 2 }).ok).toBe(false);
    expect(migrateV3ToV4(null).ok).toBe(false);
    expect(
      migrateV3ToV4({
        version: 3,
        tabs: [],
        root: {
          id: "pane",
          type: "split",
          orientation: "diagonal",
          children: [],
        },
      }).ok,
    ).toBe(false);
    expect(
      migrateV3ToV4({
        version: 3,
        tabs: [],
        root: { id: "pane", type: "split", orientation: "horizontal" },
      }).ok,
    ).toBe(false);
    expect(() => migrateV3ToV4("truncated")).not.toThrow();
  });
});
