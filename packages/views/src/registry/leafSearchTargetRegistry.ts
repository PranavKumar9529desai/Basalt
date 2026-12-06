/**
 * Leaf Search Target registry (ADR-0127).
 *
 * Every leaf type (Markdown, Canvas, Kanban, Drawing, Calendar, PDF, Plugin)
 * registers a `LeafSearchTarget` on mount so search preview, tab opening,
 * and cross-leaf highlighting share one uniform interface.
 */

export interface SearchRange {
  start: number;
  end: number;
}

export type SearchAnchor =
  | { kind: "title" }
  | { kind: "property"; key: string }
  | { kind: "line"; line: number }
  | { kind: "page"; page: number; line: number }
  | { kind: "node"; id: string }
  | { kind: "edge"; id: string }
  | { kind: "element"; id: string }
  | { kind: "card"; id: string }
  | { kind: "lane"; id: string }
  | { kind: "custom"; leaf: string; id: string };

export interface SearchFocus {
  anchor: SearchAnchor;
  ranges: SearchRange[];
}

export type LeafTextMatcher = (text: string) => SearchRange[];

export interface LeafSearchTarget {
  reveal(focus: SearchFocus): void;
  highlight(matcher: LeafTextMatcher | null): void;
}

const targets = new Map<string, LeafSearchTarget>();
let activeMatcher: LeafTextMatcher | null = null;

/** Register a leaf's search target; returns an unregister callback. */
export function registerLeafSearchTarget(
  leafId: string,
  target: LeafSearchTarget,
): () => void {
  targets.set(leafId, target);
  if (activeMatcher) {
    target.highlight(activeMatcher);
  }
  return () => {
    targets.delete(leafId);
  };
}

/** Reveal a specific search focus inside a mounted leaf. */
export function revealLeafSearchTarget(
  leafId: string,
  focus: SearchFocus,
): boolean {
  const target = targets.get(leafId);
  if (!target) return false;
  target.reveal(focus);
  return true;
}

/** Broadcast an ephemeral cross-leaf highlight matcher to all mounted leaves. */
export function broadcastLeafHighlight(matcher: LeafTextMatcher | null): void {
  activeMatcher = matcher;
  for (const target of targets.values()) {
    target.highlight(matcher);
  }
}

/** Current ephemeral cross-leaf matcher (for newly mounted leaves). */
export function getActiveLeafHighlightMatcher(): LeafTextMatcher | null {
  return activeMatcher;
}
