import { describe, it, expect, beforeEach } from "vitest";
import { useTabsStore } from "../../features/tabs";
import { workspaceService } from "./workspaceService";

describe("workspaceService", () => {
  beforeEach(() => {
    useTabsStore.setState({
      tabs: {},
      root: {
        id: "pane-1",
        type: "leaf",
        tabGroup: { id: "group-1", tabIds: [], activeTabId: null, previewTabId: null },
      },
      activePaneId: "pane-1",
      persistVersion: 0,
    });
  });

  it("opens a leaf and reports it via getLeaves and getActiveLeaf", () => {
    const id = workspaceService.openLeaf("notes/test.md", { activate: true, viewType: "markdown" });
    expect(id).toBe("tab:notes/test.md");

    const active = workspaceService.getActiveLeaf();
    expect(active?.path).toBe("notes/test.md");

    const leaves = workspaceService.getLeaves();
    expect(leaves).toHaveLength(1);
    expect(leaves[0].id).toBe(id);
  });

  it("findLeavesByType filters tabs accurately", () => {
    workspaceService.openLeaf("notes/a.md", { activate: true, pinned: true, viewType: "markdown" });
    useTabsStore.getState().openView("graph", { title: "Graph" });

    const markdownLeaves = workspaceService.findLeavesByType("markdown");
    const graphLeaves = workspaceService.findLeavesByType("graph");

    expect(markdownLeaves).toHaveLength(1);
    expect(graphLeaves).toHaveLength(1);
  });

  it("sets and persists linkedGroup", () => {
    const id = workspaceService.openLeaf("notes/a.md", { activate: true, viewType: "markdown" });
    workspaceService.setLinkedGroup(id, "group-alpha");

    const leaf = workspaceService.getActiveLeaf();
    expect(leaf?.linkedGroup).toBe("group-alpha");

    const snap = useTabsStore.getState().toWorkspaceSnapshot();
    const snapTab = snap.tabs.find((t) => t.id === id);
    expect(snapTab?.linkedGroup).toBe("group-alpha");
  });
});
