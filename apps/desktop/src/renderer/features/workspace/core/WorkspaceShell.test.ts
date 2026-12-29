import { afterEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "./Workspace";
import { WorkspaceLeaf } from "./WorkspaceLeaf";
import { WorkspaceRoot, WorkspaceSplit } from "./WorkspaceSplit";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { firstTabsIn, tabsOfLeaf } from "./workspaceLayout";
import type { WorkspaceSnapshotV5 } from "../persistence/schema";
import type { WorkspaceEventSink } from "./workspaceEvents";

let host: HTMLDivElement | null = null;
let workspaces: Workspace[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  for (const ws of workspaces) ws.dispose();
  workspaces = [];
  host?.remove();
  host = null;
});

function leafNode(
  id: string,
  viewType: string,
  state: Record<string, unknown> = {},
  pinned = false,
) {
  return {
    id,
    type: "leaf" as const,
    ...(pinned ? { pinned: true } : {}),
    state: { type: viewType, state },
  };
}

interface SnapshotOptions {
  active: string | null;
  mainLeaves?: ReturnType<typeof leafNode>[];
  leftLeaves?: ReturnType<typeof leafNode>[];
  mainCurrentTab?: number;
}

function makeSnapshot(options: SnapshotOptions): WorkspaceSnapshotV5 {
  const mainLeaves = options.mainLeaves ?? [
    leafNode("leaf-main", "markdown", { path: "main.md" }),
  ];
  const leftLeaves = options.leftLeaves ?? [
    leafNode("leaf-explorer", "file-explorer"),
  ];
  return {
    version: 5,
    main: {
      id: "pane-main",
      type: "tabs",
      currentTab: options.mainCurrentTab ?? 0,
      children: mainLeaves as never,
    },
    left: {
      id: "sidedock-left",
      type: "split",
      direction: "vertical",
      collapsed: false,
      width: 280,
      children: [
        {
          id: "pane-left",
          type: "tabs",
          currentTab: 0,
          children: leftLeaves as never,
        },
      ],
    },
    right: {
      id: "sidedock-right",
      type: "split",
      direction: "vertical",
      collapsed: true,
      width: 280,
      children: [],
    },
    active: options.active,
  };
}

function makeWorkspace(
  snapshot: WorkspaceSnapshotV5,
  events?: WorkspaceEventSink,
): Workspace {
  host = document.createElement("div");
  document.body.append(host);
  // `views` is the sole navigation source (app.views in production); this
  // stub mirrors the registry's dock-tool classification for the fixture.
  const ws = new Workspace({
    events,
    views: { isNavigation: (type) => type !== "file-explorer" && type !== "daily-calendar" },
  });
  workspaces.push(ws);
  ws.attachTo(host);
  ws.hydrate(snapshot);
  return ws;
}

function mustLeaf(ws: Workspace, id: string): WorkspaceLeaf {
  const leaf = ws.getLeafById(id);
  if (!leaf) throw new Error(`leaf ${id} missing`);
  return leaf;
}

function keydown(target: Element, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key: "Escape",
    bubbles: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}

describe("leaf close affordances", () => {
  it("view-header close unpins a pinned leaf before closing it", () => {
    const ws = makeWorkspace(
      makeSnapshot({
        active: "leaf-main",
        mainLeaves: [leafNode("leaf-main", "markdown", { path: "a.md" }, true)],
      }),
    );
    const leaf = mustLeaf(ws, "leaf-main");
    const button = leaf.viewHeaderEl.querySelector(
      ".view-header-close-button",
    );
    if (!button) throw new Error("close button missing");

    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(leaf.pinned).toBe(false);
    expect(ws.getLeafById("leaf-main")).toBe(leaf);

    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(ws.getLeafById("leaf-main")).toBeNull();
  });
});

describe("empty tab placeholder", () => {
  it("hydrates a zero-leaf main pane with one active New tab leaf", () => {
    const ws = makeWorkspace(makeSnapshot({ active: null, mainLeaves: [] }));
    const empties = ws.getLeavesOfType("empty");
    expect(empties).toHaveLength(1);
    expect(ws.activeLeaf).toBe(empties[0]);
    expect(ws.activeLeaf?.getTitle()).toBe("New tab");
    expect(ws.activeLeaf?.state.path).toBe("view://empty");
    expect(firstTabsIn(ws.rootSplit)?.leaves).toEqual(empties);
    const serialized = ws.serialize();
    expect(serialized.main.type).toBe("tabs");
    if (serialized.main.type === "tabs") {
      expect(serialized.main.children).toHaveLength(1);
    }
  });

  it("closing the sole leaf replaces it with a New tab leaf and persists it", () => {
    const ws = makeWorkspace(makeSnapshot({ active: "leaf-main" }));
    ws.closeLeaf(mustLeaf(ws, "leaf-main"));

    const empties = ws.getLeavesOfType("empty");
    expect(empties).toHaveLength(1);
    expect(ws.activeLeaf).toBe(empties[0]);
    expect(firstTabsIn(ws.rootSplit)?.leaves).toEqual(empties);

    ws.hydrate(ws.serialize());
    expect(ws.getLeavesOfType("empty")).toHaveLength(1);
    expect(ws.activeLeaf?.viewType).toBe("empty");
  });

  it("closing the last leaf of one main pane prunes that pane without a placeholder", () => {
    const ws = makeWorkspace(makeSnapshot({ active: "leaf-main" }));
    const main = mustLeaf(ws, "leaf-main");
    const split = ws.splitLeaf(main, "horizontal");

    ws.closeLeaf(split);

    expect(ws.getLeavesOfType("empty")).toHaveLength(0);
    expect(ws.rootSplit.children).toHaveLength(1);
    expect(ws.getLeafById(main.id)).toBe(main);
  });

  it("reuses the active New tab leaf when a navigation view is opened in place", () => {
    const ws = makeWorkspace(makeSnapshot({ active: null, mainLeaves: [] }));
    const empty = ws.activeLeaf;
    if (!empty) throw new Error("placeholder leaf missing");

    const opened = ws.getLeaf({
      viewType: "markdown",
      state: { path: "next.md" },
    });
    expect(opened).toBe(empty);
    opened.navigate({
      viewType: "markdown",
      state: { path: "next.md" },
    });

    expect(opened.viewType).toBe("markdown");
    expect(ws.getLeavesOfType("empty")).toHaveLength(0);
  });
});

describe("Escape handling guards", () => {
  function dockActiveWorkspace(): Workspace {
    const ws = makeWorkspace(
      makeSnapshot({ active: "leaf-main" }),
    );
    const main = mustLeaf(ws, "leaf-main");
    const explorer = mustLeaf(ws, "leaf-explorer");
    ws.setActiveLeaf(main);
    ws.setActiveLeaf(explorer);
    return ws;
  }

  it("ignores Escape originating from inputs", () => {
    const ws = dockActiveWorkspace();
    const explorer = mustLeaf(ws, "leaf-explorer");
    const input = document.createElement("input");
    explorer.contentEl.append(input);

    keydown(input);
    expect(ws.activeLeaf).toBe(explorer);
  });

  it("ignores Escape originating inside a dialog", () => {
    const ws = dockActiveWorkspace();
    const explorer = mustLeaf(ws, "leaf-explorer");
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    const span = document.createElement("span");
    dialog.append(span);
    explorer.contentEl.append(dialog);

    keydown(span);
    expect(ws.activeLeaf).toBe(explorer);
  });

  it("ignores Escape events already defaultPrevented", () => {
    const ws = dockActiveWorkspace();
    const explorer = mustLeaf(ws, "leaf-explorer");
    const div = document.createElement("div");
    explorer.contentEl.append(div);
    div.addEventListener("keydown", (event) => event.preventDefault());

    keydown(div);
    expect(ws.activeLeaf).toBe(explorer);
  });

  it("restores the navigation leaf on plain Escape", () => {
    const ws = dockActiveWorkspace();
    const explorer = mustLeaf(ws, "leaf-explorer");
    const main = mustLeaf(ws, "leaf-main");

    keydown(explorer.contentEl);
    expect(ws.activeLeaf).toBe(main);
  });
});

describe("dock-note routing", () => {
  it("creates navigation leaves in the recent navigation pane, not the dock", () => {
    const ws = makeWorkspace(makeSnapshot({ active: "leaf-main" }));
    const main = mustLeaf(ws, "leaf-main");
    const explorer = mustLeaf(ws, "leaf-explorer");
    ws.setActiveLeaf(main);
    ws.setActiveLeaf(explorer);

    const created = ws.getLeaf({
      viewType: "markdown",
      newTab: true,
      state: { path: "fresh.md" },
    });
    expect(created.isInSidedock()).toBe(false);
    expect(tabsOfLeaf(created)).toBe(tabsOfLeaf(main));
  });

  it("falls back to the root pane when no navigation leaf is recent", () => {
    const ws = makeWorkspace(makeSnapshot({ active: "leaf-explorer" }));
    expect(ws.mostRecentNavigationLeaf).toBeNull();

    const created = ws.getLeaf({
      viewType: "markdown",
      newTab: true,
      state: { path: "fresh.md" },
    });
    expect(created.isInSidedock()).toBe(false);
    expect(tabsOfLeaf(created)).toBe(firstTabsIn(ws.rootSplit));
  });

  it("keeps dock tools in the active dock pane", () => {
    const ws = makeWorkspace(makeSnapshot({ active: "leaf-explorer" }));
    const created = ws.getLeaf({
      viewType: "file-explorer",
      newTab: true,
    });
    expect(created.isInSidedock()).toBe(true);
  });
});

describe("active leaf validity notifications", () => {
  it("notifies active-leaf-changed with the fallback leaf", () => {
    const seen: Array<string | null> = [];
    const events: WorkspaceEventSink = {
      emit: (topic, payload) => {
        if (topic === "workspace:active-leaf-changed") {
          seen.push((payload as { activeLeafId: string | null }).activeLeafId);
        }
      },
    };
    const ws = makeWorkspace(
      makeSnapshot({
        active: "leaf-main",
        mainLeaves: [
          leafNode("leaf-main", "markdown", { path: "main.md" }),
          leafNode("leaf-second", "markdown", { path: "second.md" }),
          leafNode("leaf-third", "markdown", { path: "third.md" }),
        ],
        mainCurrentTab: 1,
      }),
      events,
    );
    const main = mustLeaf(ws, "leaf-main");
    const second = mustLeaf(ws, "leaf-second");
    const tabs = tabsOfLeaf(second);
    if (!tabs) throw new Error("no tabs");
    ws.setActiveLeaf(second);

    const index = tabs.children.indexOf(second);
    tabs.children.splice(index, 1);
    second.parent = null;
    const fallback = tabs.getActiveLeaf();
    seen.length = 0;

    main.setPinned(true);
    expect(ws.activeLeaf).toBe(fallback);
    expect(seen).toContain(fallback?.id);
  });
});

describe("LeafHistory hydration", () => {
  function singleLeafWorkspace(
    viewType: string,
    state: Record<string, unknown>,
  ): { ws: Workspace; leaf: WorkspaceLeaf } {
    const ws = makeWorkspace(
      makeSnapshot({
        active: "leaf-main",
        mainLeaves: [leafNode("leaf-main", viewType, state)],
      }),
    );
    return { ws, leaf: mustLeaf(ws, "leaf-main") };
  }

  it("restores history entries and index from persisted view state", () => {
    const ws = makeWorkspace(
      makeSnapshot({
        active: "leaf-main",
        mainLeaves: [
          leafNode("leaf-main", "markdown", {
            path: "b.md",
            history: [{ path: "a.md" }, { path: "b.md" }],
            historyIndex: 0,
          }),
          leafNode("leaf-second", "markdown", {
            path: "c.md",
            history: [{ path: "c.md" }],
          }),
        ],
      }),
    );
    const main = mustLeaf(ws, "leaf-main");
    expect(main.history.length).toBe(2);
    expect(main.history.index).toBe(0);
    expect(main.history.current?.path).toBe("a.md");
    expect(main.history.canGoForward()).toBe(true);

    const second = mustLeaf(ws, "leaf-second");
    expect(second.history.length).toBe(1);
    expect(second.history.index).toBe(0);
  });

  it("infers legacy file viewTypes from path extensions over the leaf fallback", () => {
    const ws = makeWorkspace(
      makeSnapshot({
        active: "leaf-main",
        mainLeaves: [
          leafNode("leaf-main", "folder", {
            path: "folder://projects",
            history: [
              { path: "note.md" },
              { path: "DSA.base" },
              { path: "drawing.excalidraw.md" },
              { path: "board.kanban.md" },
              { path: "calendar.calendar.md" },
              { path: "canvas.canvas" },
            ],
            historyIndex: 5,
          }),
        ],
      }),
    );
    try {
      const leaf = mustLeaf(ws, "leaf-main");
      expect(leaf.history.serialize().entries.map((e) => e.viewType)).toEqual([
        "markdown",
        "base",
        "drawing",
        "kanban",
        "calendar",
        "canvas",
      ]);
      expect(leaf.history.index).toBe(5);
    } finally {
      ws.dispose();
    }
  });

  it("keeps legacy empty stops and remaps the persisted index past malformed entries", () => {
    const ws = makeWorkspace(
      makeSnapshot({
        active: "leaf-main",
        mainLeaves: [
          leafNode("leaf-main", "markdown", {
            path: "a.md",
            history: [{}, { path: "a.md" }, { path: "b.md" }],
            historyIndex: 1,
          }),
          leafNode("leaf-second", "markdown", {
            path: "c.md",
            history: [{ path: "a.md" }, "malformed", { path: "c.md" }],
            historyIndex: 2,
          }),
        ],
      }),
    );
    try {
      const main = mustLeaf(ws, "leaf-main");
      expect(main.history.serialize().entries.map((e) => e.viewType)).toEqual([
        "empty",
        "markdown",
        "markdown",
      ]);
      expect(main.history.index).toBe(1);
      expect(main.history.current?.path).toBe("a.md");

      const second = mustLeaf(ws, "leaf-second");
      expect(second.history.serialize().entries.map((e) => e.path)).toEqual([
        "a.md",
        "c.md",
      ]);
      expect(second.history.index).toBe(1);
      expect(second.history.current?.path).toBe("c.md");
    } finally {
      ws.dispose();
    }
  });

  it("infers viewType for legacy history entries from folder:// and view:// paths", () => {
    const ws = makeWorkspace(
      makeSnapshot({
        active: "leaf-main",
        mainLeaves: [
          leafNode("leaf-main", "folder", {
            path: "folder://projects",
            history: [
              { path: "folder://projects" },
              { path: "view://graph" },
              { path: "folder://projects/sub", viewType: "folder" },
            ],
            historyIndex: 2,
          }),
        ],
      }),
    );
    try {
      const leaf = mustLeaf(ws, "leaf-main");
      expect(leaf.history.serialize().entries.map((e) => e.viewType)).toEqual([
        "folder",
        "graph",
        "folder",
      ]);
    } finally {
      ws.dispose();
    }
  });

  it("restores viewType across folder -> markdown -> back and drops transient fields", () => {
    const { ws, leaf } = singleLeafWorkspace("folder", {
      path: "folder://projects",
      title: "projects",
    });
    try {
      leaf.navigate({
        viewType: "markdown",
        state: {
          path: "projects/alpha.md",
          title: "alpha",
          viewMode: "reading",
          line: 42,
          subpath: "h1",
          focusOnOpen: true,
          renameOnOpen: true,
        },
      });
      expect(leaf.viewType).toBe("markdown");
      expect(leaf.goBack()).toBe(true);
      expect(leaf.viewType).toBe("folder");
      expect(leaf.state).toEqual({
        path: "folder://projects",
        title: "projects",
        docEpoch: expect.any(Number),
      });
      expect(leaf.getTitle()).toBe("projects");
      expect(leaf.goForward()).toBe(true);
      expect(leaf.viewType).toBe("markdown");
      expect(leaf.state.path).toBe("projects/alpha.md");
      expect(leaf.state.viewMode).toBe("reading");
      expect(leaf.state.line).toBeUndefined();
      expect(leaf.state.subpath).toBeUndefined();
      expect(leaf.state.renameOnOpen).toBeUndefined();
      expect(leaf.history.index).toBe(1);
      expect(leaf.goToHistory(0)).toBe(true);
      expect(leaf.viewType).toBe("folder");
    } finally {
      ws.dispose();
    }
  });

  it("switches markdown <-> base without leaking the previous view's state or title", () => {
    const { ws, leaf } = singleLeafWorkspace("markdown", {
      path: "note.md",
      title: "Note",
    });
    try {
      leaf.navigate({
        viewType: "base",
        state: {
          path: "DSA.base",
          title: "DSA",
          viewState: { type: "base", tableScroll: 20 },
        },
      });
      expect(leaf.goBack()).toBe(true);
      expect(leaf.viewType).toBe("markdown");
      expect(leaf.state.path).toBe("note.md");
      expect(leaf.getTitle()).toBe("Note");
      expect(leaf.state.viewState).toBeUndefined();

      expect(leaf.goForward()).toBe(true);
      expect(leaf.viewType).toBe("base");
      expect(leaf.state.path).toBe("DSA.base");
      expect(leaf.state.title).toBe("DSA");
      expect(leaf.state.viewState).toEqual({ type: "base", tableScroll: 20 });
      expect(leaf.canGoBack()).toBe(true);
      expect(leaf.canGoForward()).toBe(false);
    } finally {
      ws.dispose();
    }
  });

  it("returns to an empty tab with its own title instead of keeping the previous title", () => {
    const { ws, leaf } = singleLeafWorkspace("empty", {
      path: "view://empty",
      title: "New tab",
    });
    try {
      leaf.navigate({
        viewType: "folder",
        state: { path: "folder://projects", title: "projects" },
      });
      expect(leaf.goBack()).toBe(true);
      expect(leaf.viewType).toBe("empty");
      expect(leaf.getTitle()).toBe("New tab");
    } finally {
      ws.dispose();
    }
  });

  it("deduplicates consecutive identical stops and truncates forward stops on new navigation", () => {
    const { ws, leaf } = singleLeafWorkspace("markdown", {
      path: "a.md",
      title: "a",
    });
    try {
      leaf.navigate({ viewType: "markdown", state: { path: "a.md", title: "a" } });
      expect(leaf.history.length).toBe(1);
      expect(leaf.canGoBack()).toBe(false);

      leaf.navigate({ viewType: "markdown", state: { path: "b.md", title: "b" } });
      expect(leaf.goBack()).toBe(true);
      expect(leaf.state.path).toBe("a.md");
      leaf.navigate({ viewType: "markdown", state: { path: "c.md", title: "c" } });
      expect(leaf.history.serialize().entries.map((e) => e.path)).toEqual([
        "a.md",
        "c.md",
      ]);
      expect(leaf.canGoForward()).toBe(false);
      expect(leaf.history.index).toBe(1);
    } finally {
      ws.dispose();
    }
  });

  it("updates the current history stop on non-navigating view-state edits", () => {
    const { ws, leaf } = singleLeafWorkspace("markdown", {
      path: "a.md",
      title: "a",
    });
    try {
      leaf.setViewState(
        {
          state: {
            ...leaf.state,
            viewMode: "reading",
            viewState: { type: "markdown", scrollTop: 120 },
          },
        },
        { pushHistory: false },
      );
      leaf.navigate({ viewType: "markdown", state: { path: "b.md", title: "b" } });
      expect(leaf.goBack()).toBe(true);
      expect(leaf.state.viewMode).toBe("reading");
      expect(leaf.state.viewState).toEqual({ type: "markdown", scrollTop: 120 });
    } finally {
      ws.dispose();
    }
  });

  it("clones viewState so mutating live leaf state cannot corrupt stored history", () => {
    const { ws, leaf } = singleLeafWorkspace("markdown", {
      path: "a.md",
      title: "a",
    });
    try {
      leaf.navigate({
        viewType: "markdown",
        state: {
          path: "a.md",
          title: "a",
          viewState: { type: "markdown", scrollTop: 1 },
        },
      });
      leaf.navigate({ viewType: "markdown", state: { path: "b.md", title: "b" } });
      expect(leaf.goBack()).toBe(true);
      const live = leaf.state.viewState as { scrollTop: number };
      live.scrollTop = 999;
      expect(leaf.goForward()).toBe(true);
      expect(leaf.goBack()).toBe(true);
      expect((leaf.state.viewState as { scrollTop: number }).scrollTop).toBe(1);
    } finally {
      ws.dispose();
    }
  });

  it("prunes dead paths from history while keeping the current index stable", () => {
    const { ws, leaf } = singleLeafWorkspace("markdown", {
      path: "docs/a.md",
      title: "a",
    });
    try {
      leaf.navigate({
        viewType: "markdown",
        state: { path: "docs/folder/b.md", title: "b" },
      });
      leaf.navigate({
        viewType: "markdown",
        state: { path: "other.md", title: "other" },
      });
      expect(leaf.pruneHistory(["docs/folder"])).toBe(true);
      expect(leaf.history.serialize()).toMatchObject({
        index: 1,
        entries: [
          { path: "docs/a.md", viewType: "markdown" },
          { path: "other.md", viewType: "markdown" },
        ],
      });
      expect(leaf.state.path).toBe("other.md");
      expect(leaf.goBack()).toBe(true);
      expect(leaf.state.path).toBe("docs/a.md");
    } finally {
      ws.dispose();
    }
  });

  it("ignores malformed persisted history", () => {
    const ws = makeWorkspace(
      makeSnapshot({
        active: "leaf-main",
        mainLeaves: [
          leafNode("leaf-main", "markdown", {
            path: "a.md",
            history: "nope",
            historyIndex: "x",
          }),
        ],
      }),
    );
    const main = mustLeaf(ws, "leaf-main");
    expect(main.history.length).toBe(1);
    expect(main.history.current?.path).toBe("a.md");
  });
});

describe("navigation defaults and dock version bumps", () => {
  it("treats daily-calendar as non-navigation and calendar as navigation", () => {
    const ws = makeWorkspace(makeSnapshot({ active: "leaf-main" }));
    expect(ws.isNavigationView("daily-calendar")).toBe(false);
    expect(ws.isNavigationView("calendar")).toBe(true);
    expect(ws.isNavigationView("file-explorer")).toBe(false);
  });

  it("publishes layout and leaf visibility changes on dock collapse and expand", () => {
    const kinds: string[] = [];
    const events: WorkspaceEventSink = {
      emit: (topic, payload) => {
        if (topic === "workspace:layout-changed") {
          kinds.push((payload as { kind: string }).kind);
        }
      },
    };
    const ws = makeWorkspace(makeSnapshot({ active: "leaf-main" }), events);
    const explorer = mustLeaf(ws, "leaf-explorer");
    let hidden = 0;
    let visible = 0;
    explorer.onDidBecomeHidden(() => { hidden += 1; });
    explorer.onDidBecomeVisible(() => { visible += 1; });

    ws.leftSplit.collapse();
    expect(kinds).toContain("dock");
    expect(hidden).toBe(1);

    ws.leftSplit.expand();
    expect(kinds.filter((kind) => kind === "dock")).toHaveLength(2);
    expect(visible).toBe(1);
  });
});

describe("hydration disposal", () => {
  it("disposes the replaced trees on hydrate", () => {
    const ws = makeWorkspace(makeSnapshot({ active: "leaf-main" }));
    const oldLeaf = mustLeaf(ws, "leaf-main");
    const oldTabs = tabsOfLeaf(oldLeaf);
    if (!oldTabs) throw new Error("no tabs");
    oldTabs.showOverflowMenu();
    const oldDock = ws.leftSplit;

    ws.hydrate(makeSnapshot({ active: "leaf-main" }));

    expect(oldLeaf.onCloseRequest).toBeNull();
    expect(oldTabs.isOverflowMenuOpen()).toBe(false);
    expect(oldDock.onDockStateChange).toBeNull();
    expect(oldTabs.containerEl.isConnected).toBe(false);
  });
});

describe("synchronous pruning", () => {
  it("disposes empty panes and splits inline when their last child leaves", () => {
    const root = new WorkspaceRoot("root-test");
    const split = new WorkspaceSplit({
      id: "split-vertical",
      direction: "vertical",
    });
    const tabs = new WorkspaceTabs({ id: "pane-empty" });
    const leaf = new WorkspaceLeaf({
      id: "leaf-real",
      viewType: "markdown",
      state: { path: "real.md" },
    });
    tabs.insertChild(leaf);
    split.insertChild(tabs);
    root.insertChild(split);
    root.insertChild(new WorkspaceTabs({ id: "pane-other" }));

    const tabsDispose = vi.fn(tabs.dispose.bind(tabs));
    const splitDispose = vi.fn(split.dispose.bind(split));
    tabs.dispose = tabsDispose;
    split.dispose = splitDispose;

    tabs.removeChild(leaf);

    expect(tabsDispose).toHaveBeenCalled();
    expect(splitDispose).toHaveBeenCalled();
    expect(root.children).toEqual([expect.any(WorkspaceTabs)]);
    expect(root.children).toHaveLength(1);
  });

  it("unwraps a single-child split into its parent and transfers dimension", () => {
    const root = new WorkspaceRoot("root-test");
    const split = new WorkspaceSplit({
      id: "split-nested",
      direction: "horizontal",
      dimension: 40,
    });
    const paneA = new WorkspaceTabs({ id: "pane-a" });
    const paneB = new WorkspaceTabs({ id: "pane-b" });
    const leftover = new WorkspaceTabs({ id: "pane-c" });
    split.insertChild(paneA);
    split.insertChild(paneB);
    root.insertChild(split);
    root.insertChild(leftover);

    const splitDispose = vi.fn(split.dispose.bind(split));
    split.dispose = splitDispose;

    split.removeChild(paneB);

    expect(splitDispose).toHaveBeenCalled();
    expect(root.children).toEqual([paneA, leftover]);
    expect(paneA.parent).toBe(root);
    expect(paneA.dimension).toBe(40);
  });

  it("keeps one owned handle per item while siblings are inserted", () => {
    const split = new WorkspaceSplit({ id: "split-h", direction: "horizontal" });
    const paneA = new WorkspaceTabs({ id: "pane-a" });
    const paneB = new WorkspaceTabs({ id: "pane-b" });
    split.insertChild(paneA);
    const handle = paneA.resizeHandleEl;
    split.insertChild(paneB, 0);

    expect(paneA.resizeHandleEl).toBe(handle);
    expect(handle.parentElement).toBe(paneA.containerEl);
    expect(handle.classList.contains("workspace-leaf-resize-handle")).toBe(true);
    expect(handle.classList.contains("tappable")).toBe(true);
    expect(paneA.containerEl.querySelectorAll("hr")).toHaveLength(1);
  });
});

describe("splitLeafAt", () => {
  function twoPaneWorkspace(): Workspace {
    return makeWorkspace({
      version: 5,
      main: {
        id: "root-split",
        type: "split",
        direction: "horizontal",
        children: [
          {
            id: "pane-a",
            type: "tabs",
            currentTab: 0,
            children: [leafNode("leaf-a", "markdown", { path: "a.md" })] as never,
          },
          {
            id: "pane-b",
            type: "tabs",
            currentTab: 0,
            children: [leafNode("leaf-b", "markdown", { path: "b.md" })] as never,
          },
        ],
      },
      left: makeSnapshot({ active: null }).left,
      right: makeSnapshot({ active: null }).right,
      active: "leaf-a",
    });
  }

  it("reuses a matching parent split, prunes the emptied source and activates the leaf", () => {
    const ws = twoPaneWorkspace();
    const paneA = ws.rootSplit.children[0] as WorkspaceTabs;
    const leaf = mustLeaf(ws, "leaf-b");

    const pane = ws.splitLeafAt(paneA, leaf, "horizontal", false);

    expect(ws.rootSplit.children).toEqual([paneA, pane]);
    expect(ws.rootSplit.children.map((child) => child.id)).toEqual([
      "pane-a",
      pane.id,
    ]);
    expect(pane.leaves).toEqual([leaf]);
    expect(ws.activeLeaf).toBe(leaf);
    expect(leaf.parent).toBe(pane);
  });

  it("wraps a target and the new pane when the axis differs", () => {
    const ws = twoPaneWorkspace();
    const paneA = ws.rootSplit.children[0] as WorkspaceTabs;
    const leaf = mustLeaf(ws, "leaf-b");

    const pane = ws.splitLeafAt(paneA, leaf, "vertical", true);

    expect(ws.rootSplit.children).toHaveLength(1);
    const wrap = ws.rootSplit.children[0] as WorkspaceSplit;
    expect(wrap).toBeInstanceOf(WorkspaceSplit);
    expect(wrap.direction).toBe("vertical");
    expect(wrap.children).toEqual([pane, paneA]);
  });
});

describe("sash drags", () => {
  function twoPaneWorkspace(): { ws: Workspace; sash: HTMLHRElement } {
    const ws = makeWorkspace({
      version: 5,
      main: {
        id: "root-split",
        type: "split",
        direction: "horizontal",
        children: [
          {
            id: "pane-a",
            type: "tabs",
            currentTab: 0,
            children: [leafNode("leaf-a", "markdown", { path: "a.md" })] as never,
          },
          {
            id: "pane-b",
            type: "tabs",
            currentTab: 0,
            children: [leafNode("leaf-b", "markdown", { path: "b.md" })] as never,
          },
        ],
      },
      left: makeSnapshot({ active: null }).left,
      right: makeSnapshot({ active: null }).right,
      active: "leaf-a",
    });
    Object.defineProperty(ws.rootSplit.containerEl, "clientWidth", {
      value: 1000,
      configurable: true,
    });
    const paneA = ws.rootSplit.children[0] as WorkspaceTabs;
    const paneB = ws.rootSplit.children[1] as WorkspaceTabs;
    paneA.dimension = 50;
    paneB.dimension = 50;
    ws.rootSplit.recomputeChildrenDimensions();
    return { ws, sash: paneA.resizeHandleEl };
  }

  it("throttles pointermove through rAF without synchronous application", () => {
    const pending: Array<() => void> = [];
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
      pending.push(cb);
      return pending.length;
    });
    vi.stubGlobal("cancelAnimationFrame", () => {});

    const { ws, sash } = twoPaneWorkspace();
    const paneA = ws.rootSplit.children[0] as WorkspaceTabs;
    const paneB = ws.rootSplit.children[1] as WorkspaceTabs;
    // Strip construction-time deferred overflow-badge frames; this test counts
    // the sash drag's own rAF throttle.
    pending.length = 0;

    sash.dispatchEvent(new MouseEvent("pointerdown", { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 200 }));
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 300 }));

    expect(pending.length).toBe(1);
    expect(paneA.containerEl.style.flexGrow).toBe("50");

    for (const cb of pending.splice(0)) cb();
    expect(paneA.containerEl.style.flexGrow).toBe("70");

    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    expect(paneA.dimension).toBeCloseTo(70);
    expect(paneB.dimension).toBeCloseTo(30);
    expect(paneA.containerEl.style.flexGrow).toBe("70");
    expect(paneB.containerEl.style.flexGrow).toBe("30");
  });

  it("removes window listeners when the split is disposed mid-drag", () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    vi.stubGlobal("cancelAnimationFrame", undefined);

    const { ws, sash } = twoPaneWorkspace();
    const paneA = ws.rootSplit.children[0] as WorkspaceTabs;

    sash.dispatchEvent(new MouseEvent("pointerdown", { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 200 }));
    expect(paneA.containerEl.style.flexGrow).toBe("60");

    ws.rootSplit.dispose();
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 400 }));
    expect(paneA.containerEl.style.flexGrow).toBe("60");
  });

  it("double-clicking a child handle resets both neighbours to equal shares", () => {
    const { ws, sash } = twoPaneWorkspace();
    const paneA = ws.rootSplit.children[0] as WorkspaceTabs;
    const paneB = ws.rootSplit.children[1] as WorkspaceTabs;

    sash.dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));

    expect(paneA.dimension).toBeNull();
    expect(paneB.dimension).toBeNull();
    expect(paneA.containerEl.style.flexGrow).toBe("");
    expect(paneB.containerEl.style.flexGrow).toBe("");
  });
});

describe("onBeforeCloseLeaf harvest hook", () => {
  it("invokes onBeforeCloseLeaf before detaching and disposing a closing leaf", () => {
    const events: string[] = [];
    host = document.createElement("div");
    document.body.append(host);
    const ws = new Workspace({
      views: { isNavigation: () => true },
      onBeforeCloseLeaf: (leaf) => {
        events.push(`harvest:${leaf.id}:${String(leaf.state.path)}:${leaf.parent ? "attached" : "detached"}`);
      },
    });
    workspaces.push(ws);
    ws.attachTo(host);
    ws.hydrate(makeSnapshot({ active: "leaf-main" }));

    const leaf = mustLeaf(ws, "leaf-main");
    const originalDetach = leaf.detach.bind(leaf);
    const originalDispose = leaf.dispose.bind(leaf);
    leaf.detach = () => {
      events.push("detach");
      originalDetach();
    };
    leaf.dispose = () => {
      events.push("dispose");
      originalDispose();
    };

    ws.closeLeaf(leaf);
    expect(events).toEqual([
      "harvest:leaf-main:main.md:attached",
      "detach",
      "dispose",
    ]);
  });

  it("does not invoke onBeforeCloseLeaf when closeActiveOrUnpin only unpins", () => {
    const onBeforeCloseLeaf = vi.fn();
    host = document.createElement("div");
    document.body.append(host);
    const ws = new Workspace({
      views: { isNavigation: () => true },
      onBeforeCloseLeaf,
    });
    workspaces.push(ws);
    ws.attachTo(host);
    ws.hydrate(
      makeSnapshot({
        active: "leaf-main",
        mainLeaves: [leafNode("leaf-main", "markdown", { path: "pinned.md" }, true)],
      }),
    );

    const leaf = mustLeaf(ws, "leaf-main");
    expect(ws.closeActiveOrUnpin(leaf)).toBe(true);
    expect(leaf.pinned).toBe(false);
    expect(onBeforeCloseLeaf).not.toHaveBeenCalled();

    expect(ws.closeActiveOrUnpin(leaf)).toBe(true);
    expect(onBeforeCloseLeaf).toHaveBeenCalledTimes(1);
    expect(onBeforeCloseLeaf).toHaveBeenCalledWith(leaf);
  });
});
