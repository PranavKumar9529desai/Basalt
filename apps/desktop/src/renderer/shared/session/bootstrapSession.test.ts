import { describe, expect, it, vi, beforeEach } from "vitest";
import type { BootResult, WorkspaceSnapshot } from "../../features/vault";
import { bootstrapSession } from "./bootstrapSession";
import { getSetting } from "../../features/settings";
import { useTabsStore, useRecentsStore } from "../../features/tabs";
import { useWorkspaceToggleStore } from "../useWorkspaceToggleStore";
import * as WorkspacePersistence from "../workspacePersistence";
import * as EditorPins from "../../features/editor";

describe("bootstrapSession", () => {
  const mockBoot: BootResult = {
    vault_path: "/test/vault",
    note_count: 42,
    vault_settings: {},
    timings: {
      boot_start_ms: 0,
      config_loaded_ms: 2,
      db_opened_ms: 5,
      tree_built_ms: 8,
      total_ms: 10,
    },
    settings: {
      theme: "dark",
      fileSortOrder: "name-desc",
      autoSaveIntervalMs: 5000,
    },
    workspace: {
      version: 2,
      tabs: {
        version: 2,
        root: {
          type: "leaf",
          id: "pane-1",
          tabGroup: { id: "pane-1", tabIds: ["tab-1"], activeTabId: "tab-1", previewTabId: null },
        },
        activePaneId: "pane-1",
        tabs: [
          {
            id: "tab-1",
            viewType: "markdown",
            title: "Note 1",
            path: "note1.md",
            isPinned: false,
            isPreview: false,
            isDirty: false,
            createdAt: 0,
            lastAccessedAt: 0,
          },
        ],
      },
      pinnedCommands: ["workspace:quick-switcher", "theme:toggle"],
      treeExpandedFolders: ["folderA"],
    },
    tree: [],
    status: "ready",
    indexing: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("hydrates settings, tabs, snapshot, recents, and pinned commands in topological order", () => {
    const initSnapshotSpy = vi.spyOn(WorkspacePersistence, "initWorkspaceSnapshot");
    const initPinsSpy = vi.spyOn(EditorPins, "initWorkspacePins");
    const normalizeSpy = vi.spyOn(useRecentsStore.getState(), "normalizePathsForVault");

    bootstrapSession(mockBoot);

    // 1. Settings
    expect(getSetting("fileSortOrder")).toBe("name-desc");

    // 2. Tabs
    expect(useTabsStore.getState().tabs["tab-1"]?.title).toBe("Note 1");

    // 3. Snapshot
    expect(initSnapshotSpy).toHaveBeenCalledWith(mockBoot.workspace);

    // 4. Recents
    expect(normalizeSpy).toHaveBeenCalledWith("/test/vault");

    // 5. Pinned commands
    expect(initPinsSpy).toHaveBeenCalledWith(
      ["workspace:quick-switcher", "theme:toggle"],
      expect.any(Function),
    );
    expect(useWorkspaceToggleStore.getState().get("pinnedCommands")).toEqual([
      "workspace:quick-switcher",
      "theme:toggle",
    ]);

    // Test callback passed to initWorkspacePins
    const pinCallback = initPinsSpy.mock.calls[0]?.[1];
    pinCallback?.(["new:command"]);
    expect(useWorkspaceToggleStore.getState().get("pinnedCommands")).toEqual(["new:command"]);
  });

  it("handles null vault_path safely without normalizing recents", () => {
    const normalizeSpy = vi.spyOn(useRecentsStore.getState(), "normalizePathsForVault");
    normalizeSpy.mockClear();

    const noVaultBoot: BootResult = {
      ...mockBoot,
      vault_path: null,
      workspace: undefined as unknown as WorkspaceSnapshot,
    };

    bootstrapSession(noVaultBoot);

    expect(normalizeSpy).not.toHaveBeenCalled();
    expect(useWorkspaceToggleStore.getState().get("pinnedCommands")).toEqual([]);
  });

  it("executes under hydration lock and does not queue an auto-save", () => {
    const setTimeoutSpy = vi.spyOn(window, "setTimeout");
    setTimeoutSpy.mockClear();

    bootstrapSession(mockBoot);

    // None of the subscriptions in workspacePersistence should have queued a debounced save (1000ms timer)
    const hasDebouncedSaveTimer = setTimeoutSpy.mock.calls.some(
      (call) => typeof call[1] === "number" && call[1] === 1000,
    );
    expect(hasDebouncedSaveTimer).toBe(false);
    setTimeoutSpy.mockRestore();
  });
});
