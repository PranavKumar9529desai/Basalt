import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { commandService } from "@workspace/commands";
import { keybindingService } from "@workspace/keybindings";
import { useShellCommands } from "./useShellCommands";
import type { WorkspaceShellState } from "../types/workspaceShellState";

vi.mock("./usePluginBridge", () => ({
  usePluginBridge: vi.fn(),
}));

describe("useShellCommands", () => {
  const createNoteInstant = vi.fn();
  const handleDeleteFromCommands = vi.fn();

  const fakeWs = {
    controller: {
      createNoteInstant,
      createCanvasInstant: vi.fn(),
      createDrawingInstant: vi.fn(),
      createKanbanInstant: vi.fn(),
      createCalendarInstant: vi.fn(),
      handleDeleteFromCommands,
    },
    openNote: vi.fn(),
    treeNodes: [],
  } as unknown as WorkspaceShellState;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("registers shell commands on mount and unregisters on unmount", () => {
    const { unmount } = renderHook(() => useShellCommands(fakeWs));

    expect(commandService.hasCommand("app:new-file")).toBe(true);
    expect(commandService.hasCommand("app:delete-file")).toBe(true);
    expect(keybindingService.bindingForCommand("app:new-file")?.key).toBe(
      "CmdOrCtrl+N",
    );
    expect(keybindingService.bindingForCommand("app:new-drawing")?.key).toBe(
      "CmdOrCtrl+Shift+D",
    );

    commandService.execute("app:new-file");
    expect(createNoteInstant).toHaveBeenCalledTimes(1);

    unmount();
    expect(commandService.hasCommand("app:new-file")).toBe(false);
    expect(
      keybindingService.bindingForCommand("app:new-file"),
    ).toBeUndefined();
  });
});
