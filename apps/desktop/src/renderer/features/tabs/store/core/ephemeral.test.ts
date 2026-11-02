import { describe, it, expect, beforeEach } from "vitest";
import { useTabsStore } from "../index";

describe("TabsStore ephemeral state", () => {
  beforeEach(() => {
    useTabsStore.setState({
      tabs: {
        "tab-1": {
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
      },
      ephemeralStates: {},
      root: {
        id: "pane-1",
        type: "leaf",
        tabGroup: {
          id: "group-1",
          tabIds: ["tab-1"],
          activeTabId: "tab-1",
          previewTabId: null,
        },
      },
      activePaneId: "pane-1",
      persistVersion: 0,
    });
  });

  it("sets and retrieves ephemeral scroll and cursor state for a tab", () => {
    expect(useTabsStore.getState().getTabEphemeralState("tab-1")).toBeUndefined();

    useTabsStore.getState().setTabEphemeralState("tab-1", {
      scrollTop: 350,
      scrollLeft: 0,
      cursor: { line: 12, ch: 4 },
    });

    const state = useTabsStore.getState().getTabEphemeralState("tab-1");
    expect(state).toEqual({
      scrollTop: 350,
      scrollLeft: 0,
      cursor: { line: 12, ch: 4 },
    });
  });

  it("updates existing ephemeral state without overwriting unaffected fields", () => {
    useTabsStore.getState().setTabEphemeralState("tab-1", {
      scrollTop: 100,
      cursor: { line: 5, ch: 2 },
    });

    useTabsStore.getState().setTabEphemeralState("tab-1", {
      scrollTop: 200,
    });

    expect(useTabsStore.getState().getTabEphemeralState("tab-1")).toEqual({
      scrollTop: 200,
      cursor: { line: 5, ch: 2 },
    });
  });

  it("cleans up ephemeral state when a tab is closed", () => {
    useTabsStore.getState().setTabEphemeralState("tab-1", { scrollTop: 500 });
    expect(useTabsStore.getState().getTabEphemeralState("tab-1")).toBeDefined();

    useTabsStore.getState().closeTab("tab-1");
    expect(useTabsStore.getState().getTabEphemeralState("tab-1")).toBeUndefined();
  });
});
