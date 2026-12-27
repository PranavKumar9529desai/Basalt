import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCommandService, type CommandService } from "@workspace/commands";
import { createCommandContributionHost } from "../src/command-contribution";
import { createCommandDeclarationServices } from "../src/command-declaration-services";
import {
  createKeybindingService,
  KeybindingService,
} from "../src/keybinding-service";
import { createScopeManager } from "../src/scope";
import type { HotkeyFileEntry, Keybinding } from "../src/types";

function ctrlKey(key: string): KeyboardEvent {
  return new KeyboardEvent("keydown", { key, ctrlKey: true });
}

describe("KeybindingService — when-clause resolution", () => {
  let commands: CommandService;
  let service: KeybindingService;
  const onAction = vi.fn();

  beforeEach(() => {
    commands = createCommandService();
    service = new KeybindingService({ commands });
    onAction.mockReset();
  });

  afterEach(() => {
    commands.dispose();
  });

  it("a binding whose when-clause is true beats an unconditional same-key binding", () => {
    service.registerAction("gated", onAction);
    service.registerAction("fallback", onAction);
    service.register({
      key: "Ctrl+B",
      when: "editorFocused",
      action: "gated",
    });
    service.register({ key: "Ctrl+B", action: "fallback" });

    service.setContext("editorFocused", true);
    const gated = service.resolve(ctrlKey("b"));
    expect(gated?.action).toBe("gated");

    service.setContext("editorFocused", false);
    const fallback = service.resolve(ctrlKey("b"));
    expect(fallback?.action).toBe("fallback");
  });

  it("falls through to an unconditional binding when no when-clause matches", () => {
    service.registerAction("a", onAction);
    service.registerAction("b", onAction);
    service.register({
      key: "Ctrl+1",
      when: "viewMode == 'reading'",
      action: "a",
    });
    service.register({ key: "Ctrl+1", action: "b" });

    expect(service.resolve(ctrlKey("1"))?.action).toBe("b");
    service.setContext("viewMode", "reading");
    expect(service.resolve(ctrlKey("1"))?.action).toBe("a");
  });

  it("does not fall back when only conditional bindings exist and none match", () => {
    service.registerAction("a", onAction);
    service.register({ key: "Ctrl+2", when: "modalOpen", action: "a" });
    expect(service.resolve(ctrlKey("2"))).toBeNull();
  });

  it("a broken when clause never matches and an unconditional twin wins", () => {
    service.registerAction("broken", onAction);
    service.registerAction("ok", onAction);
    service.register({ key: "Ctrl+3", when: "modalOpen &&", action: "broken" });
    service.register({ key: "Ctrl+3", action: "ok" });

    service.setContext("modalOpen", true);
    expect(service.resolve(ctrlKey("3"))?.action).toBe("ok");
  });

  it("compiled negated when-clauses gate on their key", () => {
    service.registerAction("acc", onAction);
    service.register({ key: "Ctrl+4", when: "!(modalOpen)", action: "acc" });

    // modalOpen absent ⇒ !modalOpen is true ⇒ binding matches.
    expect(service.resolve(ctrlKey("4"))?.action).toBe("acc");
    service.setContext("modalOpen", true);
    expect(service.resolve(ctrlKey("4"))).toBeNull();
    service.setContext("modalOpen", false);
    expect(service.resolve(ctrlKey("4"))?.action).toBe("acc");
  });

  it("handleKeydown executes a matching action and prevents default", () => {
    const handler = vi.fn();
    const event = ctrlKey("5");
    const preventDefault = vi.spyOn(event, "preventDefault");
    service.registerAction("x", handler);
    service.register({ key: "Ctrl+5", action: "x" });

    expect(service.handleKeydown(event)).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it("handleKeydown returns false without preventDefault when nothing matches", () => {
    const event = ctrlKey("9");
    const preventDefault = vi.spyOn(event, "preventDefault");
    expect(service.handleKeydown(event)).toBe(false);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it("ignores key auto-repeat so a held hotkey fires once", () => {
    const handler = vi.fn();
    service.registerAction("x", handler);
    service.register({ key: "Ctrl+5", action: "x" });

    const first = new KeyboardEvent("keydown", { key: "5", ctrlKey: true });
    const repeat = new KeyboardEvent("keydown", {
      key: "5",
      ctrlKey: true,
      repeat: true,
    });

    expect(service.handleKeydown(first)).toBe(true);
    expect(service.handleKeydown(repeat)).toBe(false);
    expect(handler).toHaveBeenCalledTimes(1);
  });
  it("executes command bindings through the command service", () => {
    const callback = vi.fn();
    commands.register({
      id: "search:open",
      name: "Search",
      available: () => true,
      action: callback,
    });
    service.register({ key: "Ctrl+6", command: "search:open" });

    const binding = service.resolve(ctrlKey("6"));
    expect(binding?.command).toBe("search:open");
    service.execute(binding as Keybinding);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("skips command bindings whose command is not registered", () => {
    service.register({ key: "Ctrl+7", command: "test:never-registered" });
    expect(service.resolve(ctrlKey("7"))).toBeNull();
  });

  it("resolves the declared CmdOrCtrl+Shift+T theme-picker binding", () => {
    const callback = vi.fn();
    commands.register({
      id: "theme:open-picker",
      name: "Theme picker",
      available: () => true,
      action: callback,
    });
    service.register({ key: "CmdOrCtrl+Shift+T", command: "theme:open-picker" });
    try {
      const event = new KeyboardEvent("keydown", {
        key: "t",
        ctrlKey: true,
        shiftKey: true,
      });
      const binding = service.resolve(event);
      expect(binding?.command).toBe("theme:open-picker");
      expect(service.handleKeydown(event)).toBe(true);
      expect(callback).toHaveBeenCalledTimes(1);
    } finally {
      commands.unregister("theme:open-picker");
    }
  });

  it("differentiates CmdOrCtrl+B for bold when editor is focused vs dock toggle when not", () => {
    commands.register({ id: "editor:bold", name: "Bold", category: "Format", available: () => true, action: () => {} });
    commands.register({ id: "dock:toggle-left", name: "Toggle Left Dock", category: "Workspace", available: () => true, action: () => {} });
    service.register({ key: "CmdOrCtrl+B", command: "editor:bold", when: "editorFocused" });
    service.register({ key: "CmdOrCtrl+B", command: "dock:toggle-left", when: "!editorFocused" });
    try {
      const event = new KeyboardEvent("keydown", {
        key: "b",
        ctrlKey: true,
      });

      service.setContext("editorFocused", true);
      expect(service.resolve(event)?.command).toBe("editor:bold");

      service.setContext("editorFocused", false);
      expect(service.resolve(event)?.command).toBe("dock:toggle-left");
    } finally {
      commands.unregister("editor:bold");
      commands.unregister("dock:toggle-left");
    }
  });

  it("resolves CmdOrCtrl+Alt+B for dock:toggle-left unconditionally", () => {
    commands.register({ id: "dock:toggle-left", name: "Toggle Left Dock", category: "Workspace", available: () => true, action: () => {} });
    service.register({ key: "CmdOrCtrl+Alt+B", command: "dock:toggle-left" });
    try {
      const event = new KeyboardEvent("keydown", {
        key: "b",
        ctrlKey: true,
        altKey: true,
      });

      service.setContext("editorFocused", true);
      expect(service.resolve(event)?.command).toBe("dock:toggle-left");

      service.setContext("editorFocused", false);
      expect(service.resolve(event)?.command).toBe("dock:toggle-left");
    } finally {
      commands.unregister("dock:toggle-left");
    }
  });

  it("resolves CmdOrCtrl+L for editor:link when editor is focused", () => {
    commands.register({ id: "editor:link", name: "WikiLink", category: "Editor", available: () => true, action: () => {} });
    service.register({ key: "CmdOrCtrl+L", command: "editor:link", when: "editorFocused" });
    try {
      const event = new KeyboardEvent("keydown", {
        key: "l",
        ctrlKey: true,
      });

      service.setContext("editorFocused", true);
      expect(service.resolve(event)?.command).toBe("editor:link");

      service.setContext("editorFocused", false);
      expect(service.resolve(event)).toBeNull();
    } finally {
      commands.unregister("editor:link");
    }
  });
});

describe("KeybindingService — custom bindings (Hotkeys section)", () => {
  let commands: CommandService;
  let service: KeybindingService;
  let stored: HotkeyFileEntry[];

  function registerHotkeyCmd(id: string) {
    commands.register({ id, name: id, available: () => true, action: () => {} });
  }

  function makeService(): KeybindingService {
    const instance = new KeybindingService({ commands });
    instance.installPersistence({
      async load() {
        return stored;
      },
      async save(entries) {
        stored = entries;
      },
    });
    return instance;
  }

  beforeEach(() => {
    stored = [];
    commands = createCommandService();
    service = makeService();
    registerHotkeyCmd("hotkey:one");
    registerHotkeyCmd("hotkey:two");
  });

  afterEach(() => {
    commands.dispose();
  });

  it("assigns a custom binding and the matcher resolves the new key", () => {
    service.register({ key: "CmdOrCtrl+J", command: "hotkey:one" });
    const result = service.setCustomBinding("hotkey:one", "CmdOrCtrl+U");

    expect(result).toEqual({ ok: true });
    expect(service.bindingForCommand("hotkey:one")?.key).toBe("CmdOrCtrl+U");
    expect(service.handleKeydown(ctrlKey("u"))).toBe(true);
    expect(service.handleKeydown(ctrlKey("j"))).toBe(false);
  });

  it("rejects a hotkey with no key portion", () => {
    expect(service.setCustomBinding("hotkey:one", "CmdOrCtrl+")).toEqual({
      ok: false,
      error: 'Invalid hotkey "CmdOrCtrl+".',
    });
  });

  it("reports conflicts between equal modifier/key combinations", () => {
    service.register({ key: "CmdOrCtrl+J", command: "hotkey:one" });
    service.register({ key: "CmdOrCtrl+K", command: "hotkey:two" });

    const result = service.setCustomBinding("hotkey:two", "CmdOrCtrl+J");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.conflict).toBe("hotkey:one");
    }
  });

  it("unbind removes the binding; reset restores the default", () => {
    service.register({ key: "CmdOrCtrl+J", command: "hotkey:one" });
    service.setCustomBinding("hotkey:one", "CmdOrCtrl+K");

    service.unbind("hotkey:one");
    expect(service.bindingForCommand("hotkey:one")).toBeUndefined();
    expect(service.handleKeydown(ctrlKey("k"))).toBe(false);

    service.resetBinding("hotkey:one");
    expect(service.bindingForCommand("hotkey:one")?.key).toBe("CmdOrCtrl+J");
  });

  it("creates a real binding for a command with no default", () => {
    registerHotkeyCmd("hotkey:three");
    const result = service.setCustomBinding("hotkey:three", "CmdOrCtrl+P");

    expect(result).toEqual({ ok: true });
    expect(service.bindingForCommand("hotkey:three")?.key).toBe("CmdOrCtrl+P");
    expect(service.handleKeydown(ctrlKey("p"))).toBe(true);
  });

  it("unbind removes a default binding without an override", () => {
    service.register({ key: "CmdOrCtrl+J", command: "hotkey:one" });
    service.unbind("hotkey:one");
    expect(service.bindingForCommand("hotkey:one")).toBeUndefined();
  });

  it("persists overrides so a fresh service instance restores them", async () => {
    registerHotkeyCmd("search:open");
    service.register({ key: "CmdOrCtrl+Shift+F", command: "search:open" });
    service.setCustomBinding("search:open", "CmdOrCtrl+K");
    await Promise.resolve();

    const reloaded = makeService();
    reloaded.register({ key: "CmdOrCtrl+Shift+F", command: "search:open" });
    await Promise.resolve();
    expect(reloaded.bindingForCommand("search:open")?.key).toBe("CmdOrCtrl+K");
  });
});

describe("KeybindingService — typed context keys and evaluated input protection", () => {
  let service: KeybindingService;
  let input: HTMLInputElement;
  let warn: ReturnType<typeof vi.spyOn>;
  const editorAction = vi.fn();
  const dockAction = vi.fn();

  function shifted(key: string): KeyboardEvent {
    return new KeyboardEvent("keydown", { key, ctrlKey: true, shiftKey: true });
  }

  function warnings(): string[] {
    return warn.mock.calls.map((args) => String(args[0]));
  }

  beforeEach(() => {
    service = new KeybindingService({ commands: createCommandService() });
    editorAction.mockReset();
    dockAction.mockReset();
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    input = document.createElement("input");
    document.body.appendChild(input);
    input.focus();
  });

  afterEach(() => {
    input.remove();
    warn.mockRestore();
  });

  it("suppresses a plain editorFocused binding but keeps !editorFocused with a text field focused", () => {
    service.registerAction("editor", editorAction);
    service.registerAction("dock", dockAction);
    service.register({
      key: "Ctrl+Shift+B",
      when: "editorFocused",
      action: "editor",
    });
    service.register({
      key: "Ctrl+Shift+D",
      when: "!editorFocused",
      action: "dock",
    });
    service.setContext("editorFocused", true);

    expect(document.activeElement).toBe(input);
    expect(service.handleKeydown(shifted("b"))).toBe(false);
    expect(editorAction).not.toHaveBeenCalled();
    expect(service.handleKeydown(shifted("d"))).toBe(true);
    expect(dockAction).toHaveBeenCalledTimes(1);
  });

  it("names an unregistered context key when the binding is loaded", () => {
    service.register({
      key: "Ctrl+Shift+8",
      when: "editorFocuse",
      action: "editor",
    });

    expect(
      warnings().some((m) =>
        m.includes('unregistered context key "editorFocuse"'),
      ),
    ).toBe(true);
    expect(service.resolve(shifted("8"))).toBeNull();
  });

  it("reports a malformed clause and an unknown key through one diagnostic path", () => {
    service.register({
      key: "Ctrl+Shift+9",
      when: "editorFocused &&",
      action: "editor",
    });
    const malformed = warnings().find((m) => m.includes("malformed clause"));

    service.register({
      key: "Ctrl+Shift+0",
      when: "editorFocuse",
      action: "editor",
    });
    const unknown = warnings().find((m) => m.includes("editorFocuse"));

    expect(malformed).toMatch(/^\[keybindings\] when clause .* is invalid \(/);
    expect(unknown).toMatch(/^\[keybindings\] when clause .* is invalid \(/);
    expect(malformed).toContain("it will never match");
    expect(unknown).toContain("it will never match");
    expect(service.resolve(shifted("9"))).toBeNull();
    expect(service.resolve(shifted("0"))).toBeNull();
  });
});

describe("KeybindingService — host factory isolation and vault reset", () => {
  it("isolates commands, keybindings, scope managers, and contributions per host", () => {
    const commandsA = createCommandService();
    const scopesA = createScopeManager();
    const keymapA = createKeybindingService({ commands: commandsA, scopeManager: scopesA });
    const contribA = createCommandContributionHost({
      services: createCommandDeclarationServices(commandsA, keymapA),
    });

    const commandsB = createCommandService();
    const scopesB = createScopeManager();
    const keymapB = createKeybindingService({ commands: commandsB, scopeManager: scopesB });

    const ranA = vi.fn();
    contribA.apply("core", [
      {
        id: "app:open-settings",
        name: "Settings",
        icon: "settings",
        defaultKeybinding: "Ctrl+K",
        available: () => true,
        action: ranA,
      },
    ]);

    expect(commandsA.hasCommand("app:open-settings")).toBe(true);
    expect(commandsB.hasCommand("app:open-settings")).toBe(false);
    expect(keymapA.handleKeydown(ctrlKey("k"))).toBe(true);
    expect(keymapB.handleKeydown(ctrlKey("k"))).toBe(false);
    expect(ranA).toHaveBeenCalledTimes(1);

    const modalA = keymapA.pushScope(undefined, "modal-a", true);
    expect(keymapA.getScopeManager().currentScope()).toBe(modalA);
    expect(keymapB.getScopeManager().currentScope().name).toBe("root");

    keymapA.dispose();
    contribA.dispose();
    commandsA.dispose();
  });

  it("clears context keys and resets scope stack on vault switch", () => {
    const commands = createCommandService();
    const scopes = createScopeManager();
    const keymap = createKeybindingService({ commands, scopeManager: scopes });
    keymap.setContext("editorFocused", true);
    keymap.setContext("modalOpen", true);
    keymap.pushScope(undefined, "overlay", true);

    expect(keymap.getContext()).toEqual({
      editorFocused: true,
      modalOpen: true,
    });
    expect(scopes.currentScope().name).toBe("overlay");

    keymap.resetForVaultSwitch();
    expect(keymap.getContext()).toEqual({});
    expect(scopes.currentScope().name).toBe("root");
  });
});

describe("KeybindingService — modal scopes", () => {
  it("ref-counts modalOpen across overlapping scopes and pops each scope", () => {
    const commands = createCommandService();
    const service = new KeybindingService({ commands });
    try {
      const first = service.pushModalScope("settings");
      expect(service.getContext().modalOpen).toBe(true);
      expect(service.getScopeManager().currentScope().isolate).toBe(true);
      const second = service.pushModalScope("export");
      expect(service.getContext().modalOpen).toBe(true);

      first.dispose();
      expect(service.getContext().modalOpen).toBe(true);
      expect(service.getScopeManager().currentScope().name).toBe("export");

      second.dispose();
      expect(service.getContext().modalOpen).toBe(false);
      expect(service.getScopeManager().currentScope().name).toBe("root");
    } finally {
      service.dispose();
      commands.dispose();
    }
  });

  it("isolates background bindings while a modal scope is open", () => {
    const commands = createCommandService();
    const service = new KeybindingService({ commands });
    const background = vi.fn();
    service.registerAction("background", background);
    service.register({ key: "CmdOrCtrl+P", action: "background" });
    const scope = service.pushModalScope("settings");
    try {
      const event = new KeyboardEvent("keydown", {
        key: "p",
        metaKey: true,
        bubbles: true,
        cancelable: true,
      });
      expect(service.handleKeydown(event)).toBe(false);
      expect(background).not.toHaveBeenCalled();
    } finally {
      scope.dispose();
      service.dispose();
      commands.dispose();
    }
  });

  it("dispatches Escape through the modal scope handler", () => {
    const commands = createCommandService();
    const service = new KeybindingService({ commands });
    const onEscape = vi.fn(() => true);
    const scope = service.pushModalScope("settings", onEscape);
    try {
      const event = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });
      expect(service.handleKeydown(event)).toBe(true);
      expect(onEscape).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);
    } finally {
      scope.dispose();
      service.dispose();
      commands.dispose();
    }
  });

  it("binds modal-scope key handlers and removes them on dispose", () => {
    const commands = createCommandService();
    const service = new KeybindingService({ commands });
    const onRight = vi.fn(() => true);
    const scope = service.pushModalScope("composer", undefined, {
      ArrowRight: onRight,
    });
    try {
      const event = new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      });
      expect(service.handleKeydown(event)).toBe(true);
      expect(onRight).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBe(true);

      const left = new KeyboardEvent("keydown", {
        key: "ArrowLeft",
        bubbles: true,
        cancelable: true,
      });
      expect(service.handleKeydown(left)).toBe(false);
      scope.dispose();
      const afterDispose = new KeyboardEvent("keydown", {
        key: "ArrowRight",
        bubbles: true,
        cancelable: true,
      });
      expect(service.handleKeydown(afterDispose)).toBe(false);
      expect(onRight).toHaveBeenCalledTimes(1);
    } finally {
      scope.dispose();
      service.dispose();
      commands.dispose();
    }
  });

  it("clears modalOpen and scope depth on vault switch reset", () => {
    const commands = createCommandService();
    const service = new KeybindingService({ commands });
    const scope = service.pushModalScope("settings");
    service.resetForVaultSwitch();
    expect(service.getContext()).toEqual({});
    expect(service.getScopeManager().currentScope().name).toBe("root");
    scope.dispose();
    expect(service.getContext()).toEqual({});
    service.dispose();
    commands.dispose();
  });
});
