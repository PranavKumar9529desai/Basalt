import { describe, expect, it, vi } from "vitest";
import { createCommandService } from "@workspace/commands/pure";
import { KeybindingService } from "../src/keybinding-service";
import {
  KEY_ALIASES as GRAMMAR_KEY_ALIASES,
  MODIFIER_ALIASES as GRAMMAR_MODIFIER_ALIASES,
} from "../src/hotkey-grammar";
import { formatHotkey } from "../src/formatter";
import { parseHotkey } from "../src/hotkey-parser";

const KEY_ALIASES: Readonly<Record<string, { canonical: string; label: string }>> = {
  enter: { canonical: "enter", label: "Enter" },
  return: { canonical: "enter", label: "Enter" },
  escape: { canonical: "escape", label: "Esc" },
  esc: { canonical: "escape", label: "Esc" },
  backspace: { canonical: "backspace", label: "Backspace" },
  tab: { canonical: "tab", label: "Tab" },
  space: { canonical: " ", label: "Space" },
  spacebar: { canonical: " ", label: "Space" },
  arrowleft: { canonical: "arrowleft", label: "Left" },
  left: { canonical: "arrowleft", label: "Left" },
  arrowright: { canonical: "arrowright", label: "Right" },
  right: { canonical: "arrowright", label: "Right" },
  arrowup: { canonical: "arrowup", label: "Up" },
  up: { canonical: "arrowup", label: "Up" },
  arrowdown: { canonical: "arrowdown", label: "Down" },
  down: { canonical: "arrowdown", label: "Down" },
  delete: { canonical: "delete", label: "Delete" },
  del: { canonical: "delete", label: "Delete" },
};

const MODIFIER_ALIASES: Readonly<Record<string, string>> = {
  cmdorctrl: "cmdorctrl",
  mod: "cmdorctrl",
  cmd: "meta",
  meta: "meta",
  ctrl: "ctrl",
  control: "ctrl",
  alt: "alt",
  option: "alt",
  opt: "alt",
  shift: "shift",
};

function ctrlKey(key: string): KeyboardEvent {
  return new KeyboardEvent("keydown", { key, ctrlKey: true });
}

describe("hotkey grammar — one binding for display and dispatch", () => {
  it("has a behaviour test for every alias the grammar owns", () => {
    expect(Object.keys(GRAMMAR_KEY_ALIASES).sort()).toEqual(
      Object.keys(KEY_ALIASES).sort(),
    );
    expect(Object.keys(GRAMMAR_MODIFIER_ALIASES).sort()).toEqual(
      Object.keys(MODIFIER_ALIASES).sort(),
    );
  });

  it("labels an aliased binding with the same key that dispatches it", () => {
    const cases = [
      { spelling: "Ctrl+Spacebar", label: "Ctrl+Space", eventKey: " " },
      { spelling: "Ctrl+Del", label: "Ctrl+Delete", eventKey: "Delete" },
    ];

    for (const { spelling, label, eventKey } of cases) {
      const service = new KeybindingService({
        commands: createCommandService(),
      });
      const handler = vi.fn();
      service.registerAction("alias-action", handler);
      service.register({ key: spelling, action: "alias-action" });

      const bound = service.getBindings().find((b) => b.action === "alias-action");
      expect(bound).toBeDefined();
      expect(formatHotkey(bound!.key, false)).toBe(label);
      expect(service.handleKeydown(ctrlKey(eventKey))).toBe(true);
      expect(handler).toHaveBeenCalledTimes(1);
    }
  });

  it("parses and formats every key alias to the same canonical binding", () => {
    for (const [spelling, { canonical, label }] of Object.entries(KEY_ALIASES)) {
      expect(parseHotkey(`Ctrl+${spelling}`, false).key, `${spelling} canonical key`).toBe(
        canonical,
      );
      expect(formatHotkey(`Ctrl+${spelling}`, false), `${spelling} label`).toBe(
        `Ctrl+${label}`,
      );
    }
  });

  it("normalises every modifier alias through the same binding", () => {
    for (const [alias, canonical] of Object.entries(MODIFIER_ALIASES)) {
      expect(parseHotkey(`${alias}+X`, false)).toEqual(
        parseHotkey(`${canonical}+X`, false),
      );
      expect(formatHotkey(`${alias}+X`, false)).toBe(
        formatHotkey(`${canonical}+X`, false),
      );
    }
  });

  it("reports a hotkey that cannot be parsed instead of silently disabling it", () => {
    const service = new KeybindingService({
      commands: createCommandService(),
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      service.register({ key: "Ctrl+", action: "broken" });
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining('invalid hotkey "Ctrl+"'),
      );
      expect(service.handleKeydown(ctrlKey("x"))).toBe(false);
    } finally {
      warn.mockRestore();
    }
  });
});
