/**
 * Live Preview — the decoration set produced for one window of the document.
 *
 * This is a build artifact, not editor state: it is produced for the visible
 * window (viewport + overscan + selection) by `buildPreviewWindow`, and the
 * document-level `StateField` that used to own it no longer exists.
 */
import type { DecorationSet } from "@codemirror/view";

export interface PreviewBuild {
  /** Decorations for nodes intersecting `window` only. */
  decorations: DecorationSet;
  /** Replace decorations (HTML, frontmatter widgets) re-exposed as atomic
   * ranges so arrow motion skips a replaced span in one step. Empty while the
   * caret is on a block (no replace emitted), so it never blocks entering to
   * edit raw source. */
  atomicRanges: DecorationSet;
  /** Code-block ranges discovered in this window (for tag skipping). */
  codeBlockRanges: { from: number; to: number }[];
  /** Per-widget parsed models for this window, keyed by spec id. Read by the
   * leaf that owns the mounted widget — never a document-wide registry. */
  widgetModels: Record<string, unknown[]>;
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
