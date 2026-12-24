import { beforeEach, describe, expect, it, vi } from "vitest";
import { commandService } from "@workspace/commands/pure";
import { keybindingService } from "@workspace/keybindings/pure";
import { registerShellCommands } from "./shellCommands";

const mocks = vi.hoisted(() => ({
  createUntitledLeaf: vi.fn(),
  requestDeleteActiveOrSelected: vi.fn(),
}));

vi.mock("../actions/workspaceActions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../actions/workspaceActions")>()),
  createUntitledLeaf: mocks.createUntitledLeaf,
  requestDeleteActiveOrSelected: mocks.requestDeleteActiveOrSelected,
}));

describe("registerShellCommands", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("registers shell commands and unregisters on dispose", () => {
    const reg = registerShellCommands();

    expect(commandService.hasCommand("app:new-file")).toBe(true);
    expect(commandService.hasCommand("app:delete-file")).toBe(true);
    expect(keybindingService.bindingForCommand("app:new-file")?.key).toBe(
      "CmdOrCtrl+N",
    );
    expect(keybindingService.bindingForCommand("app:new-drawing")?.key).toBe(
      "CmdOrCtrl+Shift+D",
    );

    commandService.execute("app:new-file");
    expect(mocks.createUntitledLeaf).toHaveBeenCalledWith("note");

    reg.dispose();
    expect(commandService.hasCommand("app:new-file")).toBe(false);
    expect(
      keybindingService.bindingForCommand("app:new-file"),
    ).toBeUndefined();
  });
});
