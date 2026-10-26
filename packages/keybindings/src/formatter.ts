import { isMacUserAgent } from "./hotkey-parser";

/**
 * Format a hotkey string like "CmdOrCtrl+Shift+P" into a human-readable platform string:
 * - On macOS: "⌘⇧P"
 * - On Windows/Linux: "Ctrl+Shift+P"
 */
export function formatHotkey(hotkey: string, isMac?: boolean): string {
  const mac = isMac ?? isMacUserAgent();
  const trimmed = hotkey.trim();
  if (!trimmed) return "";

  // Handle trailing plus: "CmdOrCtrl++"
  let keyPart = "";
  let modPart = "";
  if (trimmed.endsWith("++")) {
    keyPart = "+";
    modPart = trimmed.slice(0, -2);
  } else if (trimmed.endsWith("+") && trimmed.length > 1 && trimmed.includes("+")) {
    const lastPlus = trimmed.lastIndexOf("+");
    keyPart = "+";
    modPart = trimmed.slice(0, lastPlus);
  } else {
    const lastPlus = trimmed.lastIndexOf("+");
    if (lastPlus !== -1) {
      keyPart = trimmed.slice(lastPlus + 1).trim();
      modPart = trimmed.slice(0, lastPlus);
    } else {
      keyPart = trimmed;
      modPart = "";
    }
  }

  const modTokens = modPart
    ? modPart.split("+").map((m) => m.trim().toLowerCase())
    : [];

  const hasMod = modTokens.includes("cmdorctrl") || modTokens.includes("mod");
  const hasMeta = modTokens.includes("cmd") || modTokens.includes("meta");
  const hasCtrl = modTokens.includes("ctrl") || modTokens.includes("control");
  const hasAlt = modTokens.includes("alt") || modTokens.includes("option") || modTokens.includes("opt");
  const hasShift = modTokens.includes("shift");

  if (mac) {
    let result = "";
    if (hasCtrl) result += "⌃";
    if (hasAlt) result += "⌥";
    if (hasShift) result += "⇧";
    if (hasMod || hasMeta) result += "⌘";

    result += formatKeyGlyph(keyPart, true);
    return result;
  }

  const parts: string[] = [];
  if (hasMod || hasCtrl) parts.push("Ctrl");
  if (hasAlt) parts.push("Alt");
  if (hasShift) parts.push("Shift");
  if (hasMeta && !hasMod) parts.push("Win");

  parts.push(formatKeyGlyph(keyPart, false));
  return parts.join("+");
}

function formatKeyGlyph(key: string, mac: boolean): string {
  const lower = key.toLowerCase();
  switch (lower) {
    case "enter":
    case "return":
      return mac ? "↵" : "Enter";
    case "escape":
    case "esc":
      return "Esc";
    case "backspace":
      return mac ? "⌫" : "Backspace";
    case "tab":
      return mac ? "⇥" : "Tab";
    case "space":
    case " ":
      return "Space";
    case "arrowleft":
    case "left":
      return mac ? "←" : "Left";
    case "arrowright":
    case "right":
      return mac ? "→" : "Right";
    case "arrowup":
    case "up":
      return mac ? "↑" : "Up";
    case "arrowdown":
    case "down":
      return mac ? "↓" : "Down";
    default:
      return key.length === 1 ? key.toUpperCase() : key;
  }
}
