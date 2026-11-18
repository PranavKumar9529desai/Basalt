import { isMacUserAgent } from "./platform";

/**
 * Where an open lands, mirroring Obsidian's `getLeaf(Keymap.isModEvent(e))`:
 * a plain gesture navigates the active leaf, Mod opens a new tab, and
 * Mod+Alt splits.
 */
export type LeafMode = "current" | "tab" | "split";

/**
 * Map a click/keyboard event to an open mode. Null means "no modifier":
 * the caller's default (current) applies.
 */
export function leafModeForEvent(
  event: MouseEvent | KeyboardEvent,
): LeafMode | null {
  if ("button" in event && event.button === 1) return "tab";
  const mod = event.metaKey || event.ctrlKey;
  if (!mod) return null;
  // macOS Ctrl-click is the context-menu gesture, not a Mod open.
  if (isMacUserAgent() && event.ctrlKey && !event.metaKey) return null;
  return event.altKey ? "split" : "tab";
}

export function leafModeOrDefault(
  event: MouseEvent | KeyboardEvent,
): LeafMode {
  return leafModeForEvent(event) ?? "current";
}
