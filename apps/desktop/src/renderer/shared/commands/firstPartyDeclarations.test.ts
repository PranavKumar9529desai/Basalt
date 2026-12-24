import { commandService } from "@workspace/commands/pure";
import { keybindingService } from "@workspace/keybindings/pure";
import { describe, expect, it } from "vitest";
import { contributeCommands, firstPartyCommandDeclarations } from "./firstPartyDeclarations";

describe("first-party command contribution", () => {
  it("assembles one declaration list with unique ids", () => {
    const declarations = firstPartyCommandDeclarations();
    const ids = declarations.map((declaration) => declaration.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("boots the whole list, resolves a declared hotkey and disposes everything", () => {
    const before = commandService.getAllCommands().length;
    const disposable = contributeCommands();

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
  });
});
