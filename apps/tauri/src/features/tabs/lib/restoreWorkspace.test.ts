import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";

import { collectLeaves } from "./layoutTree";
import { useTabsStore } from "../store";
import { restoreTabWorkspace } from "./restoreWorkspace";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(() => Promise.resolve()),
}));

describe("restoreTabWorkspace", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockClear();
    useTabsStore.getState().reset();
  });

  it("restores a v2 (split-pane) snapshot", () => {
    const s = useTabsStore.getState();
    s.openPinned({ path: "a.md" });
    s.splitActivePane("vertical");
    const snap = useTabsStore.getState().toWorkspaceSnapshot();
    expect(snap.version).toBe(2);

    useTabsStore.getState().reset();
    restoreTabWorkspace({ workspace: { tabsWorkspace: snap } });

    const root = useTabsStore.getState().root;
    expect(root.type).toBe("split");
    expect(collectLeaves(root)).toHaveLength(2);
  });

  it("leaves the store untouched for malformed v2 snapshots", () => {
    const before = useTabsStore.getState().root;
    restoreTabWorkspace({
      workspace: { tabsWorkspace: { version: 2 } },
    });
    expect(useTabsStore.getState().root.type).toBe(before.type);
  });
  it("migrates persisted tab paths and IDs only inside the active vault", () => {
    const snapshot = {
      version: 2 as const,
      root: {
        id: "p1",
        type: "leaf" as const,
        tabGroup: {
          id: "g1",
          tabIds: ["tab:/vault/notes/a.md", "tab:/old-vault/b.md"],
          activeTabId: "tab:/vault/notes/a.md",
          previewTabId: null,
        },
      },
      activePaneId: "p1",
      tabs: [
        {
          id: "tab:/vault/notes/a.md",
          path: "/vault/notes/a.md",
          title: "A",
          viewType: "markdown",
          isPinned: true,
          isPreview: false,
          isDirty: false,
          createdAt: 1,
          lastAccessedAt: 1,
          history: [
            {
              path: "/vault/notes/a.md",
              title: "A",
              viewType: "markdown",
              timestamp: 1,
            },
          ],
        },
        {
          id: "tab:/old-vault/b.md",
          path: "/old-vault/b.md",
          title: "B",
          viewType: "markdown",
          isPinned: true,
          isPreview: false,
          isDirty: false,
          createdAt: 1,
          lastAccessedAt: 1,
        },
      ],
    };

    restoreTabWorkspace({
      workspace: { tabsWorkspace: snapshot, unrelated: "preserved" },
      vaultPath: "/vault",
    });

    const state = useTabsStore.getState();
    expect(state.tabs["tab:notes/a.md"]?.path).toBe("notes/a.md");
    expect(state.tabs["tab:/old-vault/b.md"]).toBeUndefined();
    expect(state.tabs["tab:notes/a.md"]?.history?.[0]?.path).toBe("notes/a.md");
    expect(state.root.type === "leaf" && state.root.tabGroup.tabIds).toEqual([
      "tab:notes/a.md",
    ]);
    expect(invoke).toHaveBeenCalledWith(
      "set_workspace_key",
      expect.objectContaining({ key: "tabsWorkspace" }),
    );
  });


  it("migrates legacy rightSidebarOpen=true to an open right dock and zeroes the key", () => {
    const snap = useTabsStore.getState().toWorkspaceSnapshot();
    restoreTabWorkspace({
      workspace: { tabsWorkspace: snap, rightSidebarOpen: true },
    });
    expect(useTabsStore.getState().docks.right?.collapsed).toBe(false);
    expect(invoke).toHaveBeenCalledWith("set_workspace_key", {
      key: "rightSidebarOpen",
      value: false,
    });
  });

  it("keeps a persisted right dock state over the legacy key", () => {
    const snap = useTabsStore.getState().toWorkspaceSnapshot();
    useTabsStore.getState().hydrateFromWorkspaceSnapshot(snap);
    useTabsStore.getState().dockSetCollapsed("right", true);
    const persisted = useTabsStore.getState().toWorkspaceSnapshot();
    useTabsStore.getState().reset();
    restoreTabWorkspace({
      workspace: { tabsWorkspace: persisted, rightSidebarOpen: true },
    });
    expect(useTabsStore.getState().docks.right?.collapsed).toBe(true);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("builds default docks for both sides when the snapshot has none", () => {
    const snap = useTabsStore.getState().toWorkspaceSnapshot();
    restoreTabWorkspace({ workspace: { tabsWorkspace: snap } });
    const { docks } = useTabsStore.getState();
    expect(docks.left).toBeDefined();
    expect(docks.right).toBeDefined();
    expect(docks.right!.collapsed).toBe(true);
  });

  it("marks background tabs as isDeferred: true and active focused tab as false", () => {
    const snap = {
      version: 2 as const,
      root: {
        id: "p1",
        type: "leaf" as const,
        tabGroup: {
          id: "g1",
          tabIds: ["tab-1", "tab-2"],
          activeTabId: "tab-1",
          previewTabId: null,
        },
      },
      activePaneId: "p1",
      tabs: [
        {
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
        {
          id: "tab-2",
          path: "notes/b.md",
          title: "B",
          viewType: "markdown",
          isPinned: false,
          isPreview: false,
          isDirty: false,
          createdAt: Date.now(),
          lastAccessedAt: Date.now(),
        },
      ],
    };

    useTabsStore.getState().reset();
    restoreTabWorkspace({ workspace: { tabsWorkspace: snap } });

    const { tabs } = useTabsStore.getState();
    expect(tabs["tab-1"]?.isDeferred).toBe(false);
    expect(tabs["tab-2"]?.isDeferred).toBe(true);
  });
});
