import {
  declareForTest,
  getTestWorkspace,
  openTabForTest,
  resetTestWorkspace,
} from "./testUtils";
import { commandService } from "@workspace/commands/pure";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { dockCommandDeclarations } from "./dockCommands";
import { workspaceCommandDeclarations } from "./workspaceCommands";
import { paneIdOfLeaf, tabsOfLeaf } from "../actions/workspaceLeaves";
import type { WorkspaceTabs } from "../../features/workspace";
const { mockQueries } = vi.hoisted(() => ({
  mockQueries: () => {
    const hostCall = vi.fn<
      (endpoint: string, args?: unknown) => Promise<unknown>
    >(async () => []);
    return new Proxy(
      {} as Record<string, (...args: unknown[]) => Promise<unknown>>,
      {
        get(_target, endpoint: string) {
          return (...args: unknown[]) =>
            hostCall(endpoint, ...args).then((value) => ({ ok: true, value }));
        },
      },
    );
  },
}));

vi.mock("@workspace/platform", async (importOriginal) => {
  return {
    ...(await importOriginal<typeof import("@workspace/platform")>()),
    queries: mockQueries(),
  };
});

function openNote(path: string): string {
  return openTabForTest({ path, viewType: "markdown" });
}

function pinTab(id: string): void {
  getTestWorkspace().getLeafById(id)?.setPinned(true);
}

describe("workspace tab commands", () => {
  beforeEach(() => {
    resetTestWorkspace();
    declareForTest(workspaceCommandDeclarations());
  });

  it("tabs:new opens an empty placeholder beside the active note", () => {
    const noteId = openNote("a.md");

    commandService.execute("tabs:new");

    const workspace = getTestWorkspace();
    const active = workspace.activeLeaf;
    expect(workspace.getLeafById(noteId)?.state.path).toBe("a.md");
    expect(active?.viewType).toBe("empty");
    expect(active?.id).not.toBe(noteId);
  });

  it("tabs:navigate-back/forward restore the entry title symmetrically", () => {
    const id = openNote("a.md");
    const leaf = getTestWorkspace().getLeafById(id)!;
    leaf.setTitle("a");
    leaf.setViewState({
      state: { ...leaf.state, path: "b.md", title: "Bee" },
    });
    leaf.setTitle("Bee");
    expect(leaf.getTitle()).toBe("Bee");

    commandService.execute("tabs:navigate-back");
    expect(leaf.state.path).toBe("a.md");
    expect(leaf.getTitle()).toBe("a");

    commandService.execute("tabs:navigate-forward");
    expect(leaf.state.path).toBe("b.md");
    expect(leaf.getTitle()).toBe("Bee");
  });

  it("tabs:close-active unpins a pinned tab before closing it", () => {
    const id = openNote("a.md");
    pinTab(id);
    getTestWorkspace().setActiveLeaf(getTestWorkspace().getLeafById(id), {
      focus: false,
    });

    commandService.execute("tabs:close-active");
    expect(getTestWorkspace().getLeafById(id)?.pinned).toBe(false);

    commandService.execute("tabs:close-active");
    expect(getTestWorkspace().getLeafById(id)).toBeNull();
  });

  it("tabs:duplicate opens an unpinned second view of the active note", () => {
    const sourceId = openNote("a.md");
    pinTab(sourceId);

    expect(commandService.execute("tabs:duplicate")).toBe(true);

    const workspace = getTestWorkspace();
    const pane = tabsOfLeaf(workspace.getLeafById(sourceId)!);
    const clone = workspace.activeLeaf;
    expect(pane?.leaves).toHaveLength(3); // default leaf + source + clone
    expect(clone?.id).not.toBe(sourceId);
    expect(clone?.state.path).toBe("a.md");
    expect(clone?.viewType).toBe("markdown");
    expect(clone?.pinned).toBe(false);
    expect(workspace.getLeafById(sourceId)?.pinned).toBe(true);
  });

  it("tabs:reopen-closed restores the last closed tab with its view state", () => {
    const id = openNote("a.md");
    const viewState = {
      type: "markdown",
      scroll: { top: 42, anchorLine: 2, anchorOffset: 3 },
      selection: { anchor: 10, head: 10 },
    };
    const leaf = getTestWorkspace().getLeafById(id)!;
    leaf.setViewState(
      { state: { ...leaf.state, viewState } },
      { pushHistory: false },
    );

    expect(commandService.execute("tabs:close-active")).toBe(true);
    expect(getTestWorkspace().getLeafById(id)).toBeNull();
    expect(commandService.isAvailable("tabs:reopen-closed")).toBe(true);

    expect(commandService.execute("tabs:reopen-closed")).toBe(true);

    const reopened = getTestWorkspace().activeLeaf;
    expect(reopened?.id).not.toBe(id);
    expect(reopened?.state.path).toBe("a.md");
    expect(reopened?.viewType).toBe("markdown");
    expect(reopened?.state.viewState).toEqual(viewState);
    expect(commandService.isAvailable("tabs:reopen-closed")).toBe(false);
  });

  it("tabs:reopen-closed keeps only a bounded number of recent closes", () => {
    const workspace = getTestWorkspace();
    for (let i = 0; i < 21; i += 1) {
      const id = openNote(`note-${i}.md`);
      workspace.closeLeaf(workspace.getLeafById(id)!);
    }

    for (let i = 0; i < 20; i += 1) {
      expect(commandService.execute("tabs:reopen-closed")).toBe(true);
    }
    expect(commandService.execute("tabs:reopen-closed")).toBe(false);
  });

  it("tabs:close-all clears the active pane but keeps pinned tabs", () => {
    const a = openNote("a.md");
    const b = openNote("b.md");
    const c = openNote("c.md");
    pinTab(b);

    expect(commandService.execute("tabs:close-all")).toBe(true);

    const workspace = getTestWorkspace();
    const pane = tabsOfLeaf(workspace.getLeafById(b)!);
    expect(pane?.leaves.map((leaf) => leaf.id)).toEqual([b]);
    expect(pane?.getActiveLeaf()?.id).toBe(b);
    expect(workspace.getLeafById(a)).toBeNull();
    expect(workspace.getLeafById(c)).toBeNull();
  });

  it("tabs:close-all self-heals a pane left with no tabs", () => {
    openNote("a.md");
    const workspace = getTestWorkspace();
    workspace.splitLeaf(workspace.activeLeaf!, "horizontal");
    const firstLeaf = workspace.getAllLeaves()[0]!;
    workspace.setActiveLeaf(firstLeaf, { focus: false });
    const closingId = firstLeaf.id;

    expect(commandService.execute("tabs:close-all")).toBe(true);

    expect(workspace.getLeafById(closingId)).toBeNull();
    // The emptied pane is normalized away: one pane remains.
    const panes = new Set(
      workspace.getAllLeaves().map((leaf) => tabsOfLeaf(leaf)?.id),
    );
    expect(panes.size).toBe(1);
  });

  it("tabs:close-all records its closed tabs for reopen", () => {
    openNote("a.md");
    openNote("b.md");

    expect(commandService.execute("tabs:close-all")).toBe(true);
    expect(commandService.execute("tabs:reopen-closed")).toBe(true);

    expect(getTestWorkspace().activeLeaf?.state.path).toBe("b.md");
  });

  it("tabs:close-all is unavailable when only pinned tabs remain", () => {
    const workspace = getTestWorkspace();
    const id = openNote("a.md");
    pinTab(id);
    for (const leaf of workspace.getAllLeaves()) {
      if (leaf.id !== id) workspace.closeLeaf(leaf);
    }

    expect(commandService.isAvailable("tabs:close-all")).toBe(false);
    expect(commandService.execute("tabs:close-all")).toBe(false);
    expect(workspace.getLeafById(id)).not.toBeNull();
  });
});

interface ThreePaneLayout {
  leftPane: WorkspaceTabs;
  topRightPane: WorkspaceTabs;
  bottomRightPane: WorkspaceTabs;
  bottomRightTabId: string;
}

/** Left pane plus a right column split into top and bottom panes. */
function makeThreePaneLayout(): ThreePaneLayout {
  const workspace = resetTestWorkspace();
  const leftLeaf = workspace.activeLeaf!;
  workspace.splitLeaf(leftLeaf, "horizontal");
  const topRightLeaf = workspace.activeLeaf!;
  workspace.splitLeaf(topRightLeaf, "vertical");
  const bottomRightLeaf = workspace.activeLeaf!;
  const layout = {
    leftPane: tabsOfLeaf(leftLeaf)!,
    topRightPane: tabsOfLeaf(topRightLeaf)!,
    bottomRightPane: tabsOfLeaf(bottomRightLeaf)!,
    bottomRightTabId: bottomRightLeaf.id,
  };
  // jsdom reports zero rects; pane-adjacency geometry needs real ones.
  const rects = new Map<
    WorkspaceTabs,
    { left: number; top: number; width: number; height: number }
  >([
    [layout.leftPane, { left: 0, top: 0, width: 400, height: 600 }],
    [layout.topRightPane, { left: 400, top: 0, width: 400, height: 300 }],
    [layout.bottomRightPane, { left: 400, top: 300, width: 400, height: 300 }],
  ]);
  for (const [pane, rect] of rects) {
    vi.spyOn(pane.containerEl, "getBoundingClientRect").mockReturnValue({
      ...rect,
      right: rect.left + rect.width,
      bottom: rect.top + rect.height,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    } as DOMRect);
  }
  return layout;
}

function activePaneId(): string {
  const active = getTestWorkspace().activeLeaf;
  return active ? paneIdOfLeaf(active) : "";
}

describe("pane focus commands", () => {
  beforeEach(() => {
    declareForTest(workspaceCommandDeclarations());
  });

  it("focuses the left and upper adjacent panes of the active pane", () => {
    const { leftPane, topRightPane, bottomRightPane } = makeThreePaneLayout();

    expect(commandService.execute("pane:focus-left")).toBe(true);
    expect(activePaneId()).toBe(leftPane.id);

    getTestWorkspace().setActiveLeaf(
      bottomRightPane.getActiveLeaf() ?? bottomRightPane.leaves[0],
      { focus: false },
    );
    expect(commandService.execute("pane:focus-up")).toBe(true);
    expect(activePaneId()).toBe(topRightPane.id);
  });

  it("focuses the facing edge pane when moving right or down", () => {
    const { leftPane, topRightPane, bottomRightPane } = makeThreePaneLayout();

    getTestWorkspace().setActiveLeaf(
      leftPane.getActiveLeaf() ?? leftPane.leaves[0],
      { focus: false },
    );
    expect(commandService.execute("pane:focus-right")).toBe(true);
    expect(activePaneId()).toBe(topRightPane.id);

    expect(commandService.execute("pane:focus-down")).toBe(true);
    expect(activePaneId()).toBe(bottomRightPane.id);
  });

  it("hides focus commands with no pane in the requested direction", () => {
    const { bottomRightPane } = makeThreePaneLayout();

    for (const id of ["pane:focus-right", "pane:focus-down"]) {
      expect(commandService.isAvailable(id)).toBe(false);
      expect(commandService.execute(id)).toBe(false);
    }
    expect(activePaneId()).toBe(bottomRightPane.id);
  });
});

describe("move tab to adjacent pane commands", () => {
  beforeEach(() => {
    declareForTest(workspaceCommandDeclarations());
  });

  it("moves the active tab left and focuses the destination pane", () => {
    const { leftPane, bottomRightPane, bottomRightTabId } =
      makeThreePaneLayout();

    expect(commandService.execute("tabs:move-to-pane-left")).toBe(true);

    const workspace = getTestWorkspace();
    expect(tabsOfLeaf(workspace.getLeafById(bottomRightTabId)!)?.id).toBe(
      leftPane.id,
    );
    expect(paneIdOfLeaf(workspace.getLeafById(bottomRightTabId)!)).toBe(
      leftPane.id,
    );
    expect(activePaneId()).toBe(leftPane.id);
    expect(tabsOfLeaf(workspace.getLeafById(bottomRightTabId)!)).toBe(leftPane);
    expect(bottomRightPane.leaves).toHaveLength(0);
  });

  it("hides the move command when no pane is adjacent in that direction", () => {
    const { leftPane, bottomRightPane, bottomRightTabId } =
      makeThreePaneLayout();
    getTestWorkspace().setActiveLeaf(
      leftPane.getActiveLeaf() ?? leftPane.leaves[0],
      { focus: false },
    );

    expect(commandService.isAvailable("tabs:move-to-pane-left")).toBe(false);
    expect(commandService.execute("tabs:move-to-pane-left")).toBe(false);
    expect(
      tabsOfLeaf(getTestWorkspace().getLeafById(bottomRightTabId)!)?.id,
    ).toBe(bottomRightPane.id);
  });
});

describe("toggle both docks command", () => {
  beforeEach(() => {
    declareForTest(dockCommandDeclarations());
  });

  it("collapses both docks from a state where one is open, then reopens both", () => {
    const workspace = resetTestWorkspace();
    workspace.leftSplit.expand();
    workspace.rightSplit.collapse();
    expect(workspace.leftSplit.collapsed).toBe(false);
    expect(workspace.rightSplit.collapsed).toBe(true);

    expect(commandService.execute("dock:toggle-both")).toBe(true);
    expect(workspace.leftSplit.collapsed).toBe(true);
    expect(workspace.rightSplit.collapsed).toBe(true);

    expect(commandService.execute("dock:toggle-both")).toBe(true);
    expect(workspace.leftSplit.collapsed).toBe(false);
    expect(workspace.rightSplit.collapsed).toBe(false);
  });

  it("expands both docks when both are collapsed", () => {
    const workspace = resetTestWorkspace();
    expect(workspace.leftSplit.collapsed).toBe(true);
    expect(workspace.rightSplit.collapsed).toBe(true);

    commandService.execute("dock:toggle-both");
    expect(workspace.leftSplit.collapsed).toBe(false);
    expect(workspace.rightSplit.collapsed).toBe(false);
  });
});
