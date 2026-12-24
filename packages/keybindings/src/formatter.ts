import { isMacUserAgent } from "@workspace/utils/pure";
import { parseHotkey } from "./hotkey-parser";

/**
 * Format a hotkey into a human-readable platform label:
 * - On macOS: "⌘⇧P"
 * - On Windows/Linux: "Ctrl+Shift+P"
 */
export function formatHotkey(hotkey: string, isMac?: boolean): string {
  const mac = isMac ?? isMacUserAgent();
  const trimmed = hotkey.trim();
  if (!trimmed) return "";

  const parsed = parseHotkey(trimmed, mac);

  if (mac) {
    let result = "";
    if (parsed.ctrl) result += "⌃";
    if (parsed.alt) result += "⌥";
    if (parsed.shift) result += "⇧";
    if (parsed.meta) result += "⌘";
    return result + formatKeyLabel(parsed.key, true);
  }

  const parts: string[] = [];
  if (parsed.ctrl) parts.push("Ctrl");
  if (parsed.alt) parts.push("Alt");
  if (parsed.shift) parts.push("Shift");
  if (parsed.meta) parts.push("Win");
  parts.push(formatKeyLabel(parsed.key, false));
  return parts.join("+");
}

/** Render a canonical key identity; all spellings were resolved by the grammar. */
function formatKeyLabel(key: string, mac: boolean): string {
  switch (key) {
    case "enter":
      return mac ? "↵" : "Enter";
    case "escape":
      return "Esc";
    case "backspace":
      return mac ? "⌫" : "Backspace";
    case "tab":
      return mac ? "⇥" : "Tab";
    case " ":
      return "Space";
    case "arrowleft":
      return mac ? "←" : "Left";
    case "arrowright":
      return mac ? "→" : "Right";
    case "arrowup":
      return mac ? "↑" : "Up";
    case "arrowdown":
      return mac ? "↓" : "Down";
    case "delete":
      return "Delete";
    default:
      return key.length === 1 ? key.toUpperCase() : key;
  }
}
