/**
 * Link source reveal state — one rule shared by the inline mark hider and
 * click navigation, so a raw link (brackets visible) does not behave as a
 * rendered one.
 */
import type { EditorState } from "@codemirror/state";
import {
  SEARCH_HIGHLIGHT_MARGIN,
  searchHighlightRanges,
} from "../search/find-unfold";
import {
  deriveRevealContext,
  isRevealed,
  type RevealRule,
} from "./reveal-policy";

/**
 * Wikilink target/alias concealment: a range selection keeps the alias
 * rendered (ADR-061), so only a collapsed caret reveals the source.
 */
export const LINK_REVEAL: RevealRule = {
  granularity: "span",
  selectionMode: "caret-only",
  allowRawOverride: "edit-session",
};

/** True when a wikilink's raw source is currently revealed in `state`. */
export function isLinkSourceRevealed(
  state: EditorState,
  hasFocus: boolean,
  from: number,
  to: number,
): boolean {
  const reveal = deriveRevealContext(state, {
    hasFocus,
    searchHighlightRanges: searchHighlightRanges(
      state,
      { from, to },
      SEARCH_HIGHLIGHT_MARGIN,
    ),
  });
  return isRevealed(reveal, { from, to }, LINK_REVEAL);
}
