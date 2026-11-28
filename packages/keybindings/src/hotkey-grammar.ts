import type { ParsedHotkey } from "./types";

export type ModifierToken = "cmdOrCtrl" | "meta" | "ctrl" | "alt" | "shift";

/** Modifier spellings accepted in a hotkey, each mapped to one token. */
export const MODIFIER_ALIASES: Readonly<Record<string, ModifierToken>> = {
  cmdorctrl: "cmdOrCtrl",
  mod: "cmdOrCtrl",
  cmd: "meta",
  meta: "meta",
  ctrl: "ctrl",
  control: "ctrl",
  alt: "alt",
  option: "alt",
  opt: "alt",
  shift: "shift",
};

/** Key spellings accepted in a hotkey, each mapped to one canonical key identity. */
export const KEY_ALIASES: Readonly<Record<string, string>> = {
  enter: "enter",
  return: "enter",
  escape: "escape",
  esc: "escape",
  backspace: "backspace",
  tab: "tab",
  space: " ",
  spacebar: " ",
  arrowleft: "arrowleft",
  left: "arrowleft",
  arrowright: "arrowright",
  right: "arrowright",
  arrowup: "arrowup",
  up: "arrowup",
  arrowdown: "arrowdown",
  down: "arrowdown",
  delete: "delete",
  del: "delete",
};

export interface HotkeyParts {
  modifiers: string[];
  key: string;
}

/** Split a hotkey into modifier spellings and a key, with one rule for `+`. */
export function splitHotkey(hotkey: string): HotkeyParts {
  const trimmed = hotkey.trim();
  if (trimmed === "+") return { modifiers: [], key: "+" };
  if (trimmed.endsWith("++")) {
    return { modifiers: modifierTokens(trimmed.slice(0, -2)), key: "+" };
  }
  if (trimmed.endsWith("+")) {
    return { modifiers: modifierTokens(trimmed.slice(0, -1)), key: "" };
  }
  const lastPlus = trimmed.lastIndexOf("+");
  if (lastPlus === -1) return { modifiers: [], key: trimmed };
  return {
    modifiers: modifierTokens(trimmed.slice(0, lastPlus)),
    key: trimmed.slice(lastPlus + 1).trim(),
  };
}

function modifierTokens(part: string): string[] {
  return part
    .split("+")
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);
}

/** Canonical key identity for a binding spelling or a native `event.key`. */
export function canonicalizeKey(key: string): string {
  const lower = key.toLowerCase();
  return KEY_ALIASES[lower] ?? lower;
}

/** The one normalised binding consumed by the parser, formatter and matcher. */
export function parseBinding(hotkey: string, isMac: boolean): ParsedHotkey {
  const { modifiers, key } = splitHotkey(hotkey);
  let ctrl = false;
  let meta = false;
  let shift = false;
  let alt = false;
  let valid = key.length > 0;

  for (const token of modifiers) {
    const modifier = MODIFIER_ALIASES[token];
    if (!modifier) {
      valid = false;
      continue;
    }
    switch (modifier) {
      case "cmdOrCtrl":
        if (isMac) meta = true;
        else ctrl = true;
        break;
      case "meta":
        meta = true;
        break;
      case "ctrl":
        ctrl = true;
        break;
      case "alt":
        alt = true;
        break;
      case "shift":
        shift = true;
        break;
    }
  }

  return {
    key: canonicalizeKey(key),
    ctrl,
    meta,
    alt,
    shift,
    cmdOrCtrl: ctrl || meta,
    valid,
  };
}
