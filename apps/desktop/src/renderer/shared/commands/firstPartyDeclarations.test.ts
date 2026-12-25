import { createCommandService } from "@workspace/commands/pure";
import {
  createCommandDeclarationServices,
  createKeybindingService,
} from "@workspace/keybindings/pure";
import { describe, expect, it } from "vitest";
import { createContributionHost } from "../services/contributionHostInstance";
import {
  contributeCommands,
  firstPartyCommandDeclarations,
} from "./firstPartyDeclarations";

describe("first-party command contribution", () => {
  it("assembles one declaration list with unique ids", () => {
    const declarations = firstPartyCommandDeclarations();
    const ids = declarations.map((declaration) => declaration.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("boots the whole list, resolves a declared hotkey and disposes everything", () => {
    const commandService = createCommandService();
    const keybindingService = createKeybindingService({
      commands: commandService,
    });
    const contributions = createContributionHost({
      commands: createCommandDeclarationServices(
        commandService,
        keybindingService,
      ),
      registerView: () => ({ dispose: () => {} }),
      runPluginCommand: () => {},
    });

    const before = commandService.getAllCommands().length;
    const disposable = contributeCommands(contributions);

    expect(commandService.getAllCommands().length).toBeGreaterThan(before);
    expect(commandService.hasCommand("editor:save")).toBe(true);
    expect(commandService.hasCommand("tabs:close-active")).toBe(true);
    expect(keybindingService.bindingForCommand("editor:save")?.key).toBe(
      "CmdOrCtrl+S",
    );
    expect(keybindingService.bindingForCommand("command-palette:open")?.key).toBe(
      "CmdOrCtrl+P",
    );

    disposable.dispose();
    expect(commandService.getAllCommands()).toHaveLength(before);
    expect(keybindingService.bindingForCommand("editor:save")).toBeUndefined();
    expect(
      keybindingService.bindingForCommand("command-palette:open"),
    ).toBeUndefined();
    contributions.dispose();
    keybindingService.dispose();
    commandService.dispose();
  });
});
