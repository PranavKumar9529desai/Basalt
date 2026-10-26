import type { ParsedHotkey } from "./types";
export type { ParsedHotkey };

export function isMacUserAgent(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/.test(navigator.userAgent);
}

/**
 * Parse a hotkey string like "CmdOrCtrl+F", "Ctrl+Alt+B", or "CmdOrCtrl++".
 *
 * Handles:
 * - Trailing `+` (e.g. `CmdOrCtrl++` or `Ctrl++`)
 * - Mod/CmdOrCtrl mapping to Meta on macOS and Ctrl on Win/Linux
 * - Strict distinction between Ctrl and Cmd/Meta
 * - Shift and Alt modifiers
 */
export function parseHotkey(hotkey: string, isMac?: boolean): ParsedHotkey {
  const mac = isMac ?? isMacUserAgent();
  const trimmed = hotkey.trim();

  let keyPart = "";
  let modString = "";
  // Handle plus keys:
  // - "+" alone is the plus key
  // - "CmdOrCtrl++" has "+" as the key with "CmdOrCtrl" as modifier
  // - "CmdOrCtrl+" is an invalid/incomplete hotkey with missing key
  if (trimmed === "+") {
    keyPart = "+";
    modString = "";
  } else if (trimmed.endsWith("++")) {
    keyPart = "+";
    modString = trimmed.slice(0, -2);
  } else if (trimmed.endsWith("+")) {
    keyPart = "";
    modString = trimmed.slice(0, -1);
  } else {
    const lastPlus = trimmed.lastIndexOf("+");
    if (lastPlus !== -1) {
      keyPart = trimmed.slice(lastPlus + 1).trim();
      modString = trimmed.slice(0, lastPlus);
    } else {
      keyPart = trimmed;
      modString = "";
    }
  }

  let ctrl = false;
  let meta = false;
  let shift = false;
  let alt = false;

  if (modString) {
    const parts = modString.split("+").map((p) => p.trim().toLowerCase());
    for (const part of parts) {
      if (!part) continue;
      if (part === "cmdorctrl" || part === "mod") {
        if (mac) {
          meta = true;
        } else {
          ctrl = true;
        }
      } else if (part === "cmd" || part === "meta") {
        meta = true;
      } else if (part === "ctrl" || part === "control") {
        ctrl = true;
      } else if (part === "shift") {
        shift = true;
      } else if (part === "alt" || part === "option" || part === "opt") {
        alt = true;
      }
    }
  }

  return {
    key: keyPart.toLowerCase(),
    ctrl,
    meta,
    shift,
    alt,
    cmdOrCtrl: ctrl || meta,
  };
}
