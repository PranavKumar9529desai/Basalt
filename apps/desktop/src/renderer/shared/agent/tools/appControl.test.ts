// @vitest-environment jsdom
import { createCommandService } from "@workspace/commands/pure";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Workspace } from "../../../features/workspace";
import { clearAppRuntime, setAppRuntime } from "../../actions/appRuntimeRef";
import { createHostPresentation } from "../../app/hostPresentation";
import { createVaultPresentation } from "../../app/vaultPresentation";
import { commandExecute, uiState } from "./appControl";

describe("appControl agent tools", () => {
  let commandService = createCommandService();

  beforeEach(() => {
    commandService = createCommandService();
    setAppRuntime({
      app: {
        commands: commandService,
        presentation: createVaultPresentation(),
      } as never,
      hostPresentation: createHostPresentation(),
      workspace: {
        leftSplit: { collapsed: true, width: 0 },
        rightSplit: { collapsed: true, width: 0 },
        activeLeaf: null,
        getAllLeaves: () => [],
      } as never,
      vaultPath: "/vault",
      flush: async () => "clean",
      dispose: () => {},
    });
  });

  afterEach(() => {
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.removeAttribute("data-theme-mode");
    document.body.replaceChildren();
    clearAppRuntime();
    commandService.dispose();
  });

  it("commandExecute throws for unknown command ids", () => {
    expect(() => commandExecute({ id: "missing:cmd" })).toThrow(
      /unknown command "missing:cmd"/,
    );
  });

  it("commandExecute reports unavailable commands without throwing", () => {
    const id = "test:unavailable-agent-cmd";
    commandService.register({
      id,
      name: "Unavailable Test",
      available: () => false,
      action: vi.fn(),
    });
    expect(commandExecute({ id })).toEqual({
      id,
      name: "Unavailable Test",
      category: null,
      available: false,
      executed: false,
      reason: "command unavailable in current context",
    });
  });

  it("commandExecute invokes an available command with args", () => {
    const id = "test:available-agent-cmd";
    const spy = vi.fn();
    commandService.register({
      id,
      name: "Available Test",
      category: "Test",
      available: () => true,
      action: spy,
    });
    expect(commandExecute({ id, args: ["arg1", 42] })).toEqual({
      id,
      name: "Available Test",
      category: "Test",
      available: true,
      executed: true,
    });
    expect(spy).toHaveBeenCalledWith("arg1", 42);
  });

  it("uiState returns compact overlay and dock snapshot", () => {
    const snap = uiState() as Record<string, unknown>;
    expect(snap).toHaveProperty("quickSwitcher");
    expect(snap).toHaveProperty("commandPalette");
    expect(snap).toHaveProperty("settings");
    expect(snap).toHaveProperty("docks");
    expect(snap).toHaveProperty("contextMenuOpen", false);
    expect(snap).toHaveProperty("openDialogCount", 0);
  });

  it("uiState reports theme, themeMode and settings state", () => {
    document.documentElement.setAttribute("data-theme", "paper");
    document.documentElement.setAttribute("data-theme-mode", "light");
    const contentEl = document.createElement("div");
    const input = document.createElement("input");
    input.setAttribute("aria-label", "Search settings");
    input.value = "font";
    contentEl.appendChild(input);
    const settingsLeaf = {
      id: "settings-1",
      viewType: "settings",
      contentEl,
      state: { viewState: { activeSection: "appearance" } },
      getRoot: () => null,
    };
    const host = createHostPresentation();
    try {
      setAppRuntime({
        app: {
          commands: commandService,
          presentation: createVaultPresentation(),
        } as never,
        hostPresentation: host,
        workspace: {
          leftSplit: { collapsed: true, width: 0 },
          rightSplit: { collapsed: true, width: 0 },
          activeLeaf: null,
          getAllLeaves: () => [settingsLeaf],
        } as never,
        vaultPath: "/vault",
        flush: async () => "clean",
        dispose: () => {},
      });
      const snap = uiState() as {
        theme: string | null;
        themeMode: string | null;
        settingsOpen: boolean;
        settingsSection: string | null;
        settings: { open: boolean; section: string | null; searchQuery: string };
      };
      expect(snap.theme).toBe("paper");
      expect(snap.themeMode).toBe("light");
      expect(snap.settingsOpen).toBe(true);
      expect(snap.settingsSection).toBe("appearance");
      expect(snap.settings).toEqual({
        open: true,
        section: "appearance",
        searchQuery: "font",
      });
    } finally {
      host.dispose();
    }
  });

  it("uiState falls back to the stored theme manifest mode", () => {
    const host = createHostPresentation();
    try {
      host.settingsData.set("theme", "dark");
      setAppRuntime({
        app: {
          commands: commandService,
          presentation: createVaultPresentation(),
        } as never,
        hostPresentation: host,
        workspace: {
          leftSplit: { collapsed: true, width: 0 },
          rightSplit: { collapsed: true, width: 0 },
          activeLeaf: null,
          getAllLeaves: () => [],
        } as never,
        vaultPath: "/vault",
        flush: async () => "clean",
        dispose: () => {},
      });
      const snap = uiState() as {
        theme: string | null;
        themeMode: string | null;
        settingsOpen: boolean;
        settingsSection: string | null;
      };
      expect(snap.theme).toBe("dark");
      expect(snap.themeMode).toBe("dark");
      expect(snap.settingsOpen).toBe(false);
      expect(snap.settingsSection).toBeNull();
    } finally {
      host.dispose();
    }
  });

  it("uiState reports the active view of each dock pane", () => {
    const workspace = new Workspace();
    workspace.hydrate({
      version: 5,
      main: {
        id: "pane-main",
        type: "tabs",
        currentTab: 0,
        children: [
          {
            id: "n1",
            type: "leaf",
            state: { type: "markdown", state: { path: "a.md", title: "A" } },
          },
        ],
      },
      left: {
        id: "sidedock-left",
        type: "split",
        direction: "vertical",
        collapsed: false,
        width: 300,
        children: [
          {
            id: "pane-left",
            type: "tabs",
            currentTab: 1,
            children: [
              {
                id: "ex1",
                type: "leaf",
                state: { type: "file-explorer", state: { title: "Files" } },
              },
              {
                id: "bm1",
                type: "leaf",
                state: { type: "bookmarks", state: { title: "Bookmarks" } },
              },
            ],
          },
        ],
      },
      right: {
        id: "sidedock-right",
        type: "split",
        direction: "vertical",
        collapsed: true,
        width: 300,
        children: [
          {
            id: "pane-right",
            type: "tabs",
            currentTab: 0,
            children: [
              {
                id: "bl1",
                type: "leaf",
                state: { type: "backlinks", state: { title: "Backlinks" } },
              },
              {
                id: "tg1",
                type: "leaf",
                state: { type: "tags", state: { title: "Tags" } },
              },
            ],
          },
        ],
      },
      active: "n1",
    });
    const host = createHostPresentation();
    try {
      setAppRuntime({
        app: {
          commands: commandService,
          presentation: createVaultPresentation(),
        } as never,
        hostPresentation: host,
        workspace,
        vaultPath: "/vault",
        flush: async () => "clean",
        dispose: () => {},
      });
      const snap = uiState() as {
        docks: {
          left: { open: boolean; width: number; activeView: string | null };
          right: { open: boolean; width: number; activeView: string | null };
        };
      };
      expect(snap.docks.left).toEqual({
        open: true,
        width: 300,
        activeView: "bookmarks",
      });
      expect(snap.docks.right).toEqual({
        open: false,
        width: 300,
        activeView: "backlinks",
      });

      workspace.setActiveLeaf(workspace.getLeafById("tg1")!, { focus: false });
      const updated = uiState() as {
        docks: { right: { activeView: string | null } };
      };
      expect(updated.docks.right.activeView).toBe("tags");
    } finally {
      host.dispose();
      workspace.dispose();
    }
  });
});
