import { commandService } from "@workspace/commands";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { findLeaf, useTabsStore } from "../../features/tabs";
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
