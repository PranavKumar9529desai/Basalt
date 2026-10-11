import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commandService } from "@workspace/commands";
import { KeybindingService } from "../src/keybinding-service";
import type { Keybinding } from "../src/types";

function ctrlKey(key: string): KeyboardEvent {
  return new KeyboardEvent("keydown", { key, ctrlKey: true });
}

describe("KeybindingService — when-clause resolution", () => {
  let service: KeybindingService;
  const onAction = vi.fn();

  beforeEach(() => {
    service = new KeybindingService();
    onAction.mockReset();
  });

  afterEach(() => {
    // Remove test commands registered on the shared singleton.
    commandService.unregister("test:cmd");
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

  it("auto-repeat keydown fires once when initial keydown was swallowed", () => {
    const handler = vi.fn();
    service.registerAction("x", handler);
    service.register({ key: "Ctrl+Shift+T", action: "x" });

    // Initial keydown was swallowed by CEF. First event is auto-repeat:
    const firstRepeat = new KeyboardEvent("keydown", {
      key: "T",
      ctrlKey: true,
      shiftKey: true,
      repeat: true,
    });
    const secondRepeat = new KeyboardEvent("keydown", {
      key: "T",
      ctrlKey: true,
      shiftKey: true,
      repeat: true,
    });
    const keyup = new KeyboardEvent("keyup", {
      key: "T",
      ctrlKey: true,
      shiftKey: true,
    });

    // First auto-repeat fires immediately so holding triggers without waiting for key release:
    expect(service.handleKeydown(firstRepeat)).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);

    // Subsequent auto-repeats while held are suppressed:
    expect(service.handleKeydown(secondRepeat)).toBe(false);
    expect(handler).toHaveBeenCalledTimes(1);

    // Keyup dedupes and does not double-fire:
    expect(service.handleKeyup(keyup)).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("keyup fires a binding whose keydown was swallowed (CEF accelerator)", () => {
    // Regression: under CEF the first keydown of a registered accelerator
    // (Ctrl+Shift+T) never reaches the page; only keyup does. The keyup
    // handler is the recovery path.
    const handler = vi.fn();
    service.registerAction("x", handler);
    service.register({ key: "Ctrl+Shift+T", action: "x" });

    // No keydown arrived (swallowed). The keyup carries the full combo.
    const keyup = new KeyboardEvent("keyup", {
      key: "T",
      ctrlKey: true,
      shiftKey: true,
    });
    const preventDefault = vi.spyOn(keyup, "preventDefault");

    expect(service.handleKeyup(keyup)).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it("keyup does not double-fire a combo already handled on keydown", () => {
    const handler = vi.fn();
    service.registerAction("x", handler);
    service.register({ key: "Ctrl+5", action: "x" });

    const keydown = ctrlKey("5");
    const keyup = new KeyboardEvent("keyup", { key: "5", ctrlKey: true });

    expect(service.handleKeydown(keydown)).toBe(true);
    // Same combo on keyup must be deduped, not fired again.
    expect(service.handleKeyup(keyup)).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("keyup does not fire when no binding matches", () => {
    service.registerAction("x", vi.fn());
    service.register({ key: "Ctrl+5", action: "x" });

    const keyup = new KeyboardEvent("keyup", { key: "9", ctrlKey: true });
    expect(service.handleKeyup(keyup)).toBe(false);
  });

  it("executes command bindings through the command service", () => {
    const callback = vi.fn();
    commandService.registerCommand("search:open", callback);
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

  it("resolves the default CmdOrCtrl+Alt+T theme-picker binding", () => {
    const callback = vi.fn();
    commandService.registerCommand("theme:open-picker", callback);
    try {
      const event = new KeyboardEvent("keydown", {
        key: "t",
        ctrlKey: true,
        altKey: true,
      });
      const binding = service.resolve(event);
      expect(binding?.command).toBe("theme:open-picker");
      expect(service.handleKeydown(event)).toBe(true);
      expect(callback).toHaveBeenCalledTimes(1);
    } finally {
      commandService.unregister("theme:open-picker");
    }
  });

  it("differentiates CmdOrCtrl+B for bold when editor is focused vs dock toggle when not", () => {
    commandService.register({ id: "editor:bold", name: "Bold", category: "Format", callback: () => {} });
    commandService.register({ id: "dock:toggle-left", name: "Toggle Left Dock", category: "Workspace", callback: () => {} });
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
      commandService.unregister("editor:bold");
      commandService.unregister("dock:toggle-left");
    }
  });

  it("resolves CmdOrCtrl+Alt+B for dock:toggle-left unconditionally", () => {
    commandService.register({ id: "dock:toggle-left", name: "Toggle Left Dock", category: "Workspace", callback: () => {} });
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
      commandService.unregister("dock:toggle-left");
    }
  });

  it("resolves CmdOrCtrl+L for editor:link when editor is focused", () => {
    commandService.register({ id: "editor:link", name: "WikiLink", category: "Editor", callback: () => {} });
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
      commandService.unregister("editor:link");
    }
  });
});

describe("KeybindingService — custom bindings (Hotkeys section)", () => {
  let service: KeybindingService;

  function registerHotkeyCmd(id: string) {
    commandService.register({ id, name: id, callback: () => {} });
  }

  beforeEach(() => {
    // Stub localStorage so override persistence round-trips like the webview.
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => void store.clear(),
    });
    service = new KeybindingService();
    registerHotkeyCmd("hotkey:one");
    registerHotkeyCmd("hotkey:two");
  });

  afterEach(() => {
    commandService.unregister("hotkey:one");
    commandService.unregister("hotkey:two");
    vi.unstubAllGlobals();
  });

  it("assigns a custom binding and the matcher resolves the new key", () => {
    service.register({ key: "CmdOrCtrl+J", command: "hotkey:one" });
    const result = service.setCustomBinding("hotkey:one", "CmdOrCtrl+K");

    expect(result).toEqual({ ok: true });
    expect(service.bindingForCommand("hotkey:one")?.key).toBe("CmdOrCtrl+K");
    expect(service.handleKeydown(ctrlKey("k"))).toBe(true);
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

  it("persists overrides so a fresh service instance restores them", () => {
    // `search:open` ships a default binding (CmdOrCtrl+F) in keybindings.json,
    // so it exists on every fresh service instance.
    service.setCustomBinding("search:open", "CmdOrCtrl+K");

    const reloaded = new KeybindingService();
    expect(reloaded.bindingForCommand("search:open")?.key).toBe("CmdOrCtrl+K");
  });
});
