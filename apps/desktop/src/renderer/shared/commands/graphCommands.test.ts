import { declareForTest } from "./testUtils";
import { commandService } from "@workspace/commands";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useGraphControlsStore } from "../../features/graph";
import { findLeaf, useTabsStore } from "../../features/tabs";
import { workspaceCommandDeclarations } from "./workspaceCommands";

vi.mock("@workspace/platform", () => ({
  invoke: vi.fn().mockResolvedValue(undefined),
}));

function activeTabViewType(): string | undefined {
  const state = useTabsStore.getState();
  const leaf = findLeaf(state.root, state.activePaneId);
  const activeId = leaf?.tabGroup.activeTabId;
  return activeId ? state.tabs[activeId]?.viewType : undefined;
}

describe("local graph command", () => {
  beforeEach(() => {
    useTabsStore.getState().reset();
    useGraphControlsStore.getState().resetControls();
    declareForTest(workspaceCommandDeclarations());
  });

  it("graph:open-local opens a graph leaf scoped to the active note", () => {
    useTabsStore
      .getState()
      .openTab({ path: "notes/Alpha.md", viewType: "markdown" });

    expect(commandService.execute("graph:open-local")).toBe(true);

    expect(activeTabViewType()).toBe("graph");
    const controls = useGraphControlsStore.getState();
    expect(controls.local).toBe(true);
    expect(controls.localRoot).toBe("notes/Alpha.md");
  });

  it("graph:open-local is unavailable without an active note", () => {
    expect(commandService.isAvailable("graph:open-local")).toBe(false);
    expect(commandService.execute("graph:open-local")).toBe(false);
    expect(
      Object.values(useTabsStore.getState().tabs).some(
        (tab) => tab.viewType === "graph",
      ),
    ).toBe(false);
  });

  it("graph:open-local is unavailable when the active tab is not a note", () => {
    useTabsStore.getState().openView("graph", { title: "Graph" });

    expect(commandService.isAvailable("graph:open-local")).toBe(false);
    expect(useGraphControlsStore.getState().local).toBe(false);
  });
});
