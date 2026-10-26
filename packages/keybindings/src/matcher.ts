import type { ParsedHotkey } from "./types";

/**
 * Keystrokes that must NEVER trigger application commands.
 * - In-flight IME composition (CJK candidate selection).
 * - Dead-key initiation (e.g. Option+e -> acute accent).
 * - Bare modifier keydown events (user pressing Shift alone).
 */
export function shouldIgnoreKeyboardEvent(e: KeyboardEvent): boolean {
  if (e.isComposing || e.key === "Process" || e.key === "Dead") {
    return true;
  }
  if (e.which === 229) {
    return true;
  }
  if (
    e.key === "Control" ||
    e.key === "Shift" ||
    e.key === "Alt" ||
    e.key === "Meta" ||
    e.key === "AltGraph"
  ) {
    return true;
  }
  return false;
}

/**
 * Returns true if AltGraph is active on European keyboards (German, Polish, etc.).
 * In Chromium, AltGraph sets ctrlKey=true and altKey=true.
 */
export function isAltGraphActive(e: KeyboardEvent): boolean {
  return typeof e.getModifierState === "function" && e.getModifierState("AltGraph");
}

/** Check whether document.activeElement is an input, textarea, or non-editor editable. */
export function isInputFocused(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.activeElement;
  if (!el) return false;
  if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return true;
  if (
    el instanceof HTMLElement &&
    el.isContentEditable &&
    !el.closest(".cm-content")
  ) {
    return true;
  }
  return false;
}

/** Check whether document.activeElement is inside the CodeMirror text editor surface. */
export function isEditorTextFocused(): boolean {
  if (typeof document === "undefined") return false;
  const el = document.activeElement;
  if (!el) return false;
  return Boolean(el.closest(".cm-editor .cm-content"));
}

/**
 * Normalize key names for consistent matching.
 */
function normalizeKey(key: string): string {
  const k = key.toLowerCase();
  switch (k) {
    case "esc":
      return "escape";
    case "return":
      return "enter";
    case "space":
    case "spacebar":
      return " ";
    case "left":
      return "arrowleft";
    case "right":
      return "arrowright";
    case "up":
      return "arrowup";
    case "down":
      return "arrowdown";
    case "del":
      return "delete";
    default:
      return k;
  }
}

/**
 * Match a parsed hotkey against a native KeyboardEvent.
 */
export function matchesHotkey(
  parsed: ParsedHotkey,
  event: KeyboardEvent,
): boolean {
  if (shouldIgnoreKeyboardEvent(event)) {
    return false;
  }

  // AltGraph on European keyboards fires with ctrlKey=true and altKey=true.
  // Unless the hotkey explicitly targets AltGraph, suppress to allow normal typing.
  if (isAltGraphActive(event)) {
    return false;
  }

  // Modifier checks
  if (event.ctrlKey !== parsed.ctrl) return false;
  if (event.metaKey !== parsed.meta) return false;
  if (event.altKey !== parsed.alt) return false;

  const targetKey = normalizeKey(parsed.key);
  const eventKey = normalizeKey(event.key);

  // Allow shifted symbols where event.key produces the target symbol directly (e.g. '+' via Shift+= or '|' via Shift+\)
  const isShiftedSymbol =
    targetKey === "+" ||
    (parsed.shift && targetKey === "\\" && eventKey === "|");
  if (event.shiftKey !== parsed.shift && !isShiftedSymbol) return false;

  if (
    targetKey === eventKey ||
    (targetKey === "+" && (eventKey === "+" || eventKey === "=")) ||
    (targetKey === "\\" && eventKey === "|")
  ) {
    return true;
  }

  return false;
}
