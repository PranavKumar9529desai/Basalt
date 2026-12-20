/**
 * Live Preview — the decoration set produced for one window of the document.
 *
 * This is a build artifact, not editor state: it is produced for the visible
 * window (viewport + overscan + selection) by `buildPreviewWindow`, and the
 * document-level `StateField` that used to own it no longer exists.
 */
import type { DecorationSet } from "@codemirror/view";
import type { RevealSpan } from "../types";

export interface PreviewBuild {
  /** Decorations for nodes intersecting `window` only. */
  decorations: DecorationSet;
  inlineDecorations: DecorationSet;
  blockDecorations: DecorationSet;
  /** Ranges that are atoms for cursor motion: block-widget replaces (HTML,
   *  frontmatter) and every concealed run. Emitted only while the caret is not
   *  on the revealed source — a concealed range has no widget or raw text to
   *  enter, so atomicity never blocks editing. */
  atomicRanges: DecorationSet;
  /** Every reveal-eligible block/replace span the walk met, including the
   *  ones whose decoration was omitted because the source is revealed, and
   *  beside-source specs that emit nothing while untouched. The cache compares
   *  these across selection changes so a revealed widget rebuilds back in. */
  revealSpans: readonly RevealSpan[];
  /** Code-block ranges discovered in this window (for tag skipping). */
  codeBlockRanges: { from: number; to: number }[];
  /** The window this build covers. */
  window: { from: number; to: number };
  /** DOM focus at build time (drives cursor-reveal behaviour). */
  hasFocus: boolean;
  /** Build mode that produced this value. */
  mode: "window" | "document";
  /** False while the parse has not covered the last requested window: either
   *  this build stopped at the parse frontier, or it deliberately kept the
   *  previous set because the fresh one would have dropped visible blocks. The
   *  view plugin rebuilds when the background parse grows the tree. */
  complete: boolean;
}
