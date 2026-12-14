import { afterEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "./Workspace";
import { WorkspaceLeaf } from "./WorkspaceLeaf";
import { WorkspaceRoot } from "./WorkspaceRoot";
import { WorkspaceSplit } from "./WorkspaceSplit";
import { WorkspaceTabs } from "./WorkspaceTabs";
import { normalizeLayoutTree } from "./normalizer";
import { firstTabsIn, tabsOfLeaf } from "./treeWalk";
import type { WorkspaceSnapshotV4 } from "../persistence/schema";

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

function makeSnapshot(options: SnapshotOptions): WorkspaceSnapshotV4 {
  const mainLeaves = options.mainLeaves ?? [
    leafNode("leaf-main", "markdown", { path: "main.md" }),
  ];
  const leftLeaves = options.leftLeaves ?? [
    leafNode("leaf-explorer", "file-explorer"),
  ];
  return {
    version: 4,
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
  snapshot: WorkspaceSnapshotV4,
  onActiveLeafChange?: (leaf: WorkspaceLeaf | null) => void,
): Workspace {
  host = document.createElement("div");
  document.body.append(host);
  const ws = new Workspace({ onActiveLeafChange });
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
  it("notifies onActiveLeafChange with the fallback leaf", () => {
    const seen: Array<string | null> = [];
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
      (leaf) => seen.push(leaf?.id ?? null),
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

  it("bumps the change version on dock collapse and expand", () => {
    const ws = makeWorkspace(makeSnapshot({ active: "leaf-main" }));
    let notifications = 0;
    const unsubscribe = ws.subscribe(() => {
      notifications += 1;
    });

    const before = ws.getChangeVersion();
    ws.leftSplit.collapse();
    expect(ws.getChangeVersion()).toBeGreaterThan(before);
    expect(notifications).toBeGreaterThan(0);

    const collapsedVersion = ws.getChangeVersion();
    ws.leftSplit.expand();
    expect(ws.getChangeVersion()).toBeGreaterThan(collapsedVersion);
    unsubscribe();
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

describe("normalizer disposal of pruned nodes", () => {
  it("disposes empty panes and unwrapped single-child splits", () => {
    const root = new WorkspaceRoot("root-test");
    const emptyTabs = new WorkspaceTabs({ id: "pane-empty" });
    const leaf = new WorkspaceLeaf({
      id: "leaf-real",
      viewType: "markdown",
      state: { path: "real.md" },
    });
    const realTabs = new WorkspaceTabs({ id: "pane-real" });
    realTabs.insertChild(leaf);
    const single = new WorkspaceSplit({
      id: "split-single",
      direction: "vertical",
    });
    single.insertChild(realTabs);
    root.insertChild(emptyTabs);
    root.insertChild(single);

    emptyTabs.dispose = vi.fn(emptyTabs.dispose.bind(emptyTabs));
    const realDispose = single.dispose.bind(single);
    single.dispose = vi.fn(realDispose);

    normalizeLayoutTree(root);

    expect(vi.mocked(emptyTabs.dispose).mock.calls.length).toBeGreaterThan(0);
    expect(vi.mocked(single.dispose).mock.calls.length).toBeGreaterThan(0);
    expect(root.children).toEqual([realTabs]);
  });
});

describe("sash drags", () => {
  function twoPaneWorkspace(): { ws: Workspace; sash: HTMLButtonElement } {
    const ws = makeWorkspace({
      version: 4,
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
    const sash = ws.rootSplit.getSashElements()[0];
    if (!sash) throw new Error("sash missing");
    return { ws, sash };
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

    sash.dispatchEvent(new MouseEvent("pointerdown", { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 200 }));
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 300 }));

    expect(pending.length).toBe(1);
    expect(paneA.containerEl.style.flexBasis).toBe("50%");

    for (const cb of pending.splice(0)) cb();
    expect(paneA.containerEl.style.flexBasis).toBe("70%");

    window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    expect(paneA.dimension).toBeCloseTo(70);
    expect(paneB.dimension).toBeCloseTo(30);
  });

  it("removes window listeners when the split is disposed mid-drag", () => {
    vi.stubGlobal("requestAnimationFrame", undefined);
    vi.stubGlobal("cancelAnimationFrame", undefined);

    const { ws, sash } = twoPaneWorkspace();
    const paneA = ws.rootSplit.children[0] as WorkspaceTabs;

    sash.dispatchEvent(new MouseEvent("pointerdown", { clientX: 100, bubbles: true }));
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 200 }));
    expect(paneA.containerEl.style.flexBasis).toBe("60%");

    ws.rootSplit.dispose();
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 400 }));
    expect(paneA.containerEl.style.flexBasis).toBe("60%");
  });

  it("expands a single-child split with stale dimension to 100% and splits it 50/50", () => {
    const snap = makeSnapshot({ active: "leaf-main" });
    if (snap.main.type === "tabs") snap.main.dimension = 50;
    const ws = makeWorkspace(snap);
    const pane = ws.rootSplit.children[0] as WorkspaceTabs;

    expect(pane.dimension).toBe(100);
    expect(pane.containerEl.style.flexBasis).toBe("100%");
    expect(pane.containerEl.style.flexGrow).toBe("1");

    const second = ws.splitLeaf(mustLeaf(ws, "leaf-main"), "horizontal");
    const secondPane = tabsOfLeaf(second);
    expect(pane.dimension).toBe(50);
    expect(secondPane?.dimension).toBe(50);
    expect(pane.containerEl.style.flexBasis).toBe("50%");
    expect(secondPane?.containerEl.style.flexBasis).toBe("50%");
  });
});
