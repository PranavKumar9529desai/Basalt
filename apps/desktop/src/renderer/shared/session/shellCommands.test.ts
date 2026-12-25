import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCommandService } from "@workspace/commands/pure";
import {
  createCommandDeclarationServices,
  createKeybindingService,
} from "@workspace/keybindings/pure";
import { createContributionHost } from "../services/contributionHostInstance";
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
    const commands = createCommandService();
    const keymap = createKeybindingService({ commands });
    const contributions = createContributionHost({
      commands: createCommandDeclarationServices(commands, keymap),
      registerView: () => ({ dispose: () => {} }),
      runPluginCommand: () => {},
    });

    const reg = registerShellCommands(contributions);

    expect(commands.hasCommand("app:new-file")).toBe(true);
    expect(commands.hasCommand("app:delete-file")).toBe(true);
    expect(keymap.bindingForCommand("app:new-file")?.key).toBe("CmdOrCtrl+N");
    expect(keymap.bindingForCommand("app:new-drawing")?.key).toBe(
      "CmdOrCtrl+Shift+D",
    );

    commands.execute("app:new-file");
    expect(mocks.createUntitledLeaf).toHaveBeenCalledWith("note");

    reg.dispose();
    expect(commands.hasCommand("app:new-file")).toBe(false);
    expect(keymap.bindingForCommand("app:new-file")).toBeUndefined();
    contributions.dispose();
    keymap.dispose();
    commands.dispose();
  });
});
