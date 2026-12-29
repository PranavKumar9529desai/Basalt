import { COMMANDS, createCommandService } from "@workspace/commands/pure";
import {
  createCommandDeclarationServices,
  createKeybindingService,
} from "@workspace/keybindings/pure";
import { describe, expect, it } from "vitest";
import { createContributionHost } from "../services/contributionHostInstance";
import { shellCommandDeclarations } from "../session/shellCommands";
import {
  allDevCommandDeclarations,
  editorAndTableCommandDeclarations,
} from "./editorCommandContributions";
import {
  contributeCommands,
  firstPartyHostCommandDeclarations,
  validateRenderedCommandDeclarations,
} from "./firstPartyDeclarations";

function allFirstPartyDeclarations() {
  return [
    ...firstPartyHostCommandDeclarations(),
    ...editorAndTableCommandDeclarations(),
  ];
}

function allRenderedDeclarations() {
  const devActive = import.meta.env.DEV || __VITE_BENCH__;
  return [
    ...allFirstPartyDeclarations(),
    ...(devActive ? [] : allDevCommandDeclarations()),
    ...shellCommandDeclarations(),
  ];
}

describe("first-party command contribution", () => {
  it("assembles one declaration list with unique ids", () => {
    const declarations = allFirstPartyDeclarations();
    const ids = declarations.map((declaration) => declaration.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("validates the combined rendered declarations against the unfiltered manifest", () => {
    expect(validateRenderedCommandDeclarations(allRenderedDeclarations())).toEqual([]);
    const diagnostics = validateRenderedCommandDeclarations([]);
    expect(
      diagnostics.filter((diagnostic) => diagnostic.code === "manifest-id-without-handler"),
    ).toHaveLength(COMMANDS.length);
    expect(
      diagnostics.every(
        (diagnostic) =>
          diagnostic.code === "manifest-id-without-handler" ||
          diagnostic.code === "required-default-without-declaration",
      ),
    ).toBe(true);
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
    const devActive = import.meta.env.DEV || __VITE_BENCH__;
    const disposable = contributeCommands(contributions, [
      ...editorAndTableCommandDeclarations(),
      ...(devActive ? [] : allDevCommandDeclarations()),
    ]);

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
