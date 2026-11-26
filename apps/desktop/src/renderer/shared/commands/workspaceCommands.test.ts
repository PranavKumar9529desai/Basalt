import { commandService } from "@workspace/commands";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  findLeaf,
  findLeafByTab,
  useTabsStore,
} from "../../features/tabs";
import { registerDockCommands } from "./dockCommands";
import { registerWorkspaceCommands } from "./workspaceCommands";

vi.mock("@workspace/platform", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
}));

describe("workspace tab commands", () => {
  beforeEach(() => {
    useTabsStore.getState().reset();
    registerWorkspaceCommands();
  });

  it("tabs:new opens an empty placeholder beside the active note", () => {
    const noteId = useTabsStore
      .getState()
      .openTab({ path: "a.md", viewType: "markdown" });

    commandService.execute("tabs:new");

    const state = useTabsStore.getState();
    const leaf = findLeaf(state.root, state.activePaneId);
    const activeId = leaf?.tabGroup.activeTabId;
    const activeTab = activeId ? state.tabs[activeId] : undefined;
    expect(state.tabs[noteId].path).toBe("a.md");
    expect(activeTab?.viewType).toBe("empty");
    expect(activeTab?.id).not.toBe(noteId);
  });

  it("tabs:close-active unpins a pinned tab before closing it", () => {
    const id = useTabsStore
      .getState()
      .openTab({ path: "a.md", viewType: "markdown" });
    useTabsStore.getState().pinTab(id);

    commandService.execute("tabs:close-active");
    expect(useTabsStore.getState().tabs[id]?.isPinned).toBe(false);

    commandService.execute("tabs:close-active");
    expect(useTabsStore.getState().tabs[id]).toBeUndefined();
  });
});

interface ThreePaneLayout {
  leftPaneId: string;
  topRightPaneId: string;
  bottomRightPaneId: string;
  bottomRightTabId: string;
}

/** Left pane plus a right column split into top and bottom panes. */
function makeThreePaneLayout(): ThreePaneLayout {
  useTabsStore.getState().reset();
  const leftPaneId = useTabsStore.getState().activePaneId;
  useTabsStore.getState().splitActivePane("horizontal");
  const topRightPaneId = useTabsStore.getState().activePaneId;
  useTabsStore.getState().splitActivePane("vertical");
  const state = useTabsStore.getState();
  const bottomRightPaneId = state.activePaneId;
  const bottomRightTabId =
    findLeaf(state.root, bottomRightPaneId)?.tabGroup.activeTabId ?? "";
  return {
    leftPaneId,
    topRightPaneId,
    bottomRightPaneId,
    bottomRightTabId,
  };
}

describe("pane focus commands", () => {
  beforeEach(() => {
    registerWorkspaceCommands();
  });

  it("focuses the left and upper adjacent panes of the active pane", () => {
    const { leftPaneId, topRightPaneId, bottomRightPaneId } =
      makeThreePaneLayout();

    expect(commandService.execute("pane:focus-left")).toBe(true);
    expect(useTabsStore.getState().activePaneId).toBe(leftPaneId);

    useTabsStore.getState().activatePane(bottomRightPaneId);
    expect(commandService.execute("pane:focus-up")).toBe(true);
    expect(useTabsStore.getState().activePaneId).toBe(topRightPaneId);
  });

  it("focuses the facing edge pane when moving right or down", () => {
    const { leftPaneId, topRightPaneId, bottomRightPaneId } =
      makeThreePaneLayout();

    useTabsStore.getState().activatePane(leftPaneId);
    expect(commandService.execute("pane:focus-right")).toBe(true);
    expect(useTabsStore.getState().activePaneId).toBe(topRightPaneId);

    expect(commandService.execute("pane:focus-down")).toBe(true);
    expect(useTabsStore.getState().activePaneId).toBe(bottomRightPaneId);
  });

  it("hides focus commands with no pane in the requested direction", () => {
    const { bottomRightPaneId } = makeThreePaneLayout();

    for (const id of ["pane:focus-right", "pane:focus-down"]) {
      expect(commandService.isAvailable(id)).toBe(false);
      expect(commandService.execute(id)).toBe(false);
    }
    expect(useTabsStore.getState().activePaneId).toBe(bottomRightPaneId);
  });
});

describe("move tab to adjacent pane commands", () => {
  beforeEach(() => {
    registerWorkspaceCommands();
  });

  it("moves the active tab left and focuses the destination pane", () => {
    const { leftPaneId, bottomRightPaneId, bottomRightTabId } =
      makeThreePaneLayout();

    expect(commandService.execute("tabs:move-to-pane-left")).toBe(true);

    const state = useTabsStore.getState();
    expect(findLeafByTab(state.root, bottomRightTabId)?.id).toBe(leftPaneId);
    expect(findLeaf(state.root, leftPaneId)?.tabGroup.activeTabId).toBe(
      bottomRightTabId,
    );
    expect(state.activePaneId).toBe(leftPaneId);
    expect(findLeaf(state.root, bottomRightPaneId)).toBeNull();
  });

  it("hides the move command when no pane is adjacent in that direction", () => {
    const { leftPaneId, bottomRightPaneId, bottomRightTabId } =
      makeThreePaneLayout();
    useTabsStore.getState().activatePane(leftPaneId);

    expect(commandService.isAvailable("tabs:move-to-pane-left")).toBe(false);
    expect(commandService.execute("tabs:move-to-pane-left")).toBe(false);
    expect(
      findLeafByTab(useTabsStore.getState().root, bottomRightTabId)?.id,
    ).toBe(bottomRightPaneId);
  });
});

describe("toggle both docks command", () => {
  beforeEach(() => {
    registerDockCommands();
  });

  it("collapses both docks from a state where one is open, then reopens both", () => {
    useTabsStore.getState().reset();
    useTabsStore.getState().dockBuildDefaults("left");
    useTabsStore.getState().dockBuildDefaults("right");
    expect(useTabsStore.getState().docks.left?.collapsed).toBe(false);
    expect(useTabsStore.getState().docks.right?.collapsed).toBe(true);

    expect(commandService.execute("dock:toggle-both")).toBe(true);
    expect(useTabsStore.getState().docks.left?.collapsed).toBe(true);
    expect(useTabsStore.getState().docks.right?.collapsed).toBe(true);

    expect(commandService.execute("dock:toggle-both")).toBe(true);
    expect(useTabsStore.getState().docks.left?.collapsed).toBe(false);
    expect(useTabsStore.getState().docks.right?.collapsed).toBe(false);
  });

  it("materializes absent docks before toggling them", () => {
    useTabsStore.getState().reset();
    expect(useTabsStore.getState().docks.left).toBeUndefined();
    expect(useTabsStore.getState().docks.right).toBeUndefined();

    commandService.execute("dock:toggle-both");
    expect(useTabsStore.getState().docks.left?.collapsed).toBe(true);
    expect(useTabsStore.getState().docks.right?.collapsed).toBe(true);
  });
});
