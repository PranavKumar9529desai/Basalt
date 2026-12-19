import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BootResult, WorkspaceSnapshot } from "../../features/vault";
import { bootstrapSession } from "./bootstrapSession";
import { getSetting } from "../../features/settings";
import { useRecentsStore } from "../../features/workspace";
import { useVaultTreeStore } from "../../features/vault";
import {
  clearRecentCommands,
  getPinnedCommands,
  getRecentCommands,
  recordRecentCommand,
  setPinnedCommands,
  setRecentStorageAdapter,
} from "@workspace/commands";
import * as CommandPins from "../commands/workspacePins";
import * as CommandRecents from "../commands/workspaceCommandRecents";
import { setAppRuntime, clearAppRuntime } from "../actions/appRuntimeRef";

describe("bootstrapSession", () => {
  const mockWorkspace = {
    version: 2,
    tabs: {
      version: 2,
      root: {
        type: "leaf",
        id: "pane-1",
        tabGroup: {
          id: "pane-1",
          tabIds: ["tab-1"],
          activeTabId: "tab-1",
          previewTabId: null,
        },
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
          createdAt: 0,
        },
      ],
    },
    pinnedCommands: ["workspace:quick-switcher", "theme:toggle"],
    commandRecents: ["workspace:command-palette", "unknown:disabled"],
    treeExpandedFolders: ["folderA"],
    recentFiles: ["notes/a.md"],
  };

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
    workspace: mockWorkspace as unknown as BootResult["workspace"],
    tree: [],
    status: "ready",
    indexing: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useRecentsStore.setState({ paths: [] });
    setRecentStorageAdapter(null);
    clearRecentCommands();
    clearAppRuntime();
  });

  afterEach(() => {
    setRecentStorageAdapter(null);
    clearRecentCommands();
    clearAppRuntime();
  });

  it("hydrates settings, recents, vault tree folders, and pinned commands", () => {
    const initPinsSpy = vi.spyOn(CommandPins, "initWorkspacePins");
    const initRecentsSpy = vi.spyOn(
      CommandRecents,
      "initWorkspaceCommandRecents",
    );
    const normalizeSpy = vi.spyOn(
      useRecentsStore.getState(),
      "normalizePathsForVault",
    );

    bootstrapSession(mockBoot);

    // 1. Settings
    expect(getSetting("fileSortOrder")).toBe("name-desc");

    // 2. Recents seeded from the snapshot and normalized for the vault.
    // (The imperative workspace hydrates from the same payload in
    // `WorkspaceHost`; bootstrap owns only the session stores.)
    expect(normalizeSpy).toHaveBeenCalledWith("/test/vault");
    expect(useRecentsStore.getState().paths).toEqual(["notes/a.md"]);

    // 3. Vault tree folders
    expect([...useVaultTreeStore.getState().openFolders]).toEqual(["folderA"]);

    // 4. Pinned commands — canonical store is @workspace/commands; the
    // workspace-pins adapter seeds it from the snapshot and reports saves back.
    expect(initPinsSpy).toHaveBeenCalledWith(
      ["workspace:quick-switcher", "theme:toggle"],
      expect.any(Function),
    );
    expect(getPinnedCommands()).toEqual([
      "workspace:quick-switcher",
      "theme:toggle",
    ]);

    // 5. Recent commands hydrate from the snapshot through the workspace
    // adapter; unknown IDs stay harmless in the stored order.
    expect(initRecentsSpy).toHaveBeenCalledWith(
      ["workspace:command-palette", "unknown:disabled"],
      expect.any(Function),
    );
    expect(getRecentCommands()).toEqual([
      "workspace:command-palette",
      "unknown:disabled",
    ]);

    // Pin changes route through the adapter and read back canonically.
    setPinnedCommands(["new:command"]);
    expect(getPinnedCommands()).toEqual(["new:command"]);
  });

  it("saves command recents through the workspace runtime on record", () => {
    const requestSaveLayout = vi.fn();
    setAppRuntime({
      workspace: { requestSaveLayout },
    } as never);

    bootstrapSession(mockBoot);
    recordRecentCommand("theme:toggle");
    expect(getRecentCommands()[0]).toBe("theme:toggle");

    // The bootstrap callback calls `workspace.requestSaveLayout` on the
    // registered runtime.
    expect(requestSaveLayout).toHaveBeenCalledTimes(1);
  });

  it("clears command recents for a no-vault boot", () => {
    bootstrapSession(mockBoot);
    expect(getRecentCommands()).toHaveLength(2);

    const noVaultBoot: BootResult = {
      ...mockBoot,
      vault_path: null,
      workspace: undefined as unknown as WorkspaceSnapshot,
    };
    bootstrapSession(noVaultBoot);
    expect(getRecentCommands()).toEqual([]);
  });

  it("handles null vault_path safely without normalizing recents", () => {
    const normalizeSpy = vi.spyOn(
      useRecentsStore.getState(),
      "normalizePathsForVault",
    );
    normalizeSpy.mockClear();

    const noVaultBoot: BootResult = {
      ...mockBoot,
      vault_path: null,
      workspace: undefined as unknown as WorkspaceSnapshot,
    };

    bootstrapSession(noVaultBoot);

    expect(normalizeSpy).not.toHaveBeenCalled();
    expect(getPinnedCommands()).toEqual([]);
  });

  it("does not queue an auto-save during bootstrap", () => {
    const setTimeoutSpy = vi.spyOn(window, "setTimeout");
    setTimeoutSpy.mockClear();

    bootstrapSession(mockBoot);

    // Store writes during hydration must not queue a debounced workspace
    // save (1000ms timer): the persistence controller gates writes until
    // hydration commits, and no runtime is registered yet here.
    const hasDebouncedSaveTimer = setTimeoutSpy.mock.calls.some(
      (call) => typeof call[1] === "number" && call[1] === 1000,
    );
    expect(hasDebouncedSaveTimer).toBe(false);
    setTimeoutSpy.mockRestore();
  });
});
