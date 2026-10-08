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
});
