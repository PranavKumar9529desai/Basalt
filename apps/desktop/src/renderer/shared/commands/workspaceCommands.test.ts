import { commandService } from "@workspace/commands";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  collectLeaves,
  findLeaf,
  useTabsStore,
  type LeafViewState,
} from "../../features/tabs";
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

  it("tabs:duplicate opens an unpinned second view of the active note", () => {
    const sourceId = useTabsStore
      .getState()
      .openTab({ path: "a.md", viewType: "markdown" });
    useTabsStore.getState().pinTab(sourceId);

    expect(commandService.execute("tabs:duplicate")).toBe(true);

    const state = useTabsStore.getState();
    const leaf = findLeaf(state.root, state.activePaneId);
    const tabIds = leaf?.tabGroup.tabIds ?? [];
    const cloneId = leaf?.tabGroup.activeTabId ?? "";
    expect(tabIds).toHaveLength(2);
    expect(cloneId).not.toBe("");
    expect(cloneId).not.toBe(sourceId);
    expect(state.tabs[cloneId]).toMatchObject({
      path: "a.md",
      viewType: "markdown",
      isPinned: false,
    });
    expect(state.tabs[sourceId]?.isPinned).toBe(true);
  });

  it("tabs:reopen-closed restores the last closed tab with its view state", () => {
    const id = useTabsStore
      .getState()
      .openTab({ path: "a.md", viewType: "markdown" });
    const viewState: LeafViewState = {
      type: "markdown",
      scroll: { top: 42, anchorLine: 2, anchorOffset: 3 },
      selection: { anchor: 10, head: 10 },
    };
    useTabsStore.getState().setTabViewState(id, viewState);

    expect(commandService.execute("tabs:close-active")).toBe(true);
    expect(useTabsStore.getState().tabs[id]).toBeUndefined();
    expect(commandService.isAvailable("tabs:reopen-closed")).toBe(true);

    expect(commandService.execute("tabs:reopen-closed")).toBe(true);

    const state = useTabsStore.getState();
    const leaf = findLeaf(state.root, state.activePaneId);
    const reopenedId = leaf?.tabGroup.activeTabId ?? "";
    expect(reopenedId).not.toBe("");
    expect(reopenedId).not.toBe(id);
    expect(state.tabs[reopenedId]).toMatchObject({
      path: "a.md",
      viewType: "markdown",
    });
    expect(state.tabs[reopenedId]?.viewState).toEqual(viewState);
    expect(commandService.isAvailable("tabs:reopen-closed")).toBe(false);
  });

  it("tabs:reopen-closed keeps only a bounded number of recent closes", () => {
    for (let i = 0; i < 21; i += 1) {
      const id = useTabsStore
        .getState()
        .openTab({ path: `note-${i}.md`, viewType: "markdown" });
      useTabsStore.getState().closeTab(id, { force: true });
    }

    for (let i = 0; i < 20; i += 1) {
      expect(commandService.execute("tabs:reopen-closed")).toBe(true);
    }
    expect(commandService.execute("tabs:reopen-closed")).toBe(false);
  });

  it("tabs:close-all clears the active pane but keeps pinned tabs", () => {
    const a = useTabsStore
      .getState()
      .openTab({ path: "a.md", viewType: "markdown" });
    const b = useTabsStore
      .getState()
      .openTab({ path: "b.md", viewType: "markdown" });
    const c = useTabsStore
      .getState()
      .openTab({ path: "c.md", viewType: "markdown" });
    useTabsStore.getState().pinTab(b);

    expect(commandService.execute("tabs:close-all")).toBe(true);

    const state = useTabsStore.getState();
    const leaf = findLeaf(state.root, state.activePaneId);
    expect(leaf?.tabGroup.tabIds).toEqual([b]);
    expect(leaf?.tabGroup.activeTabId).toBe(b);
    expect(state.tabs[a]).toBeUndefined();
    expect(state.tabs[c]).toBeUndefined();
  });

  it("tabs:close-all self-heals a pane left with no tabs", () => {
    useTabsStore.getState().openTab({ path: "a.md", viewType: "markdown" });
    useTabsStore.getState().splitActivePane("horizontal");
    const leaves = collectLeaves(useTabsStore.getState().root);
    expect(leaves).toHaveLength(2);
    const closingId = leaves[0]?.tabGroup.activeTabId ?? "";
    useTabsStore.getState().activatePane(leaves[0]?.id ?? "");

    expect(commandService.execute("tabs:close-all")).toBe(true);

    const state = useTabsStore.getState();
    expect(collectLeaves(state.root)).toHaveLength(1);
    expect(state.tabs[closingId]).toBeUndefined();
  });

  it("tabs:close-all records its closed tabs for reopen", () => {
    useTabsStore.getState().openTab({ path: "a.md", viewType: "markdown" });
    useTabsStore.getState().openTab({ path: "b.md", viewType: "markdown" });

    expect(commandService.execute("tabs:close-all")).toBe(true);
    expect(commandService.execute("tabs:reopen-closed")).toBe(true);

    const state = useTabsStore.getState();
    const leaf = findLeaf(state.root, state.activePaneId);
    const activeId = leaf?.tabGroup.activeTabId ?? "";
    expect(state.tabs[activeId]).toMatchObject({ path: "b.md" });
  });

  it("tabs:close-all is unavailable when only pinned tabs remain", () => {
    const id = useTabsStore
      .getState()
      .openTab({ path: "a.md", viewType: "markdown" });
    useTabsStore.getState().pinTab(id);

    expect(commandService.isAvailable("tabs:close-all")).toBe(false);
    expect(commandService.execute("tabs:close-all")).toBe(false);
    expect(useTabsStore.getState().tabs[id]).toBeDefined();
  });
});
