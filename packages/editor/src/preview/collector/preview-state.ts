/**
 * Live Preview — per-document state shape produced by the collector walk.
 */
import type { DecorationSet } from "@codemirror/view";

export interface PreviewState {
  decorations: DecorationSet;
  /** Replace decorations (HTML, frontmatter widgets) re-exposed as atomic
   * ranges so arrow motion skips a replaced span in one step. Empty while the
   * caret is on a block (no replace emitted), so it never blocks entering to
   * edit raw source. */
  atomicRanges: DecorationSet;
  /** Code-block ranges discovered during the walk; shared with the viewport-
   * scoped tags plugin so it can skip code blocks without its own scan. */
  codeBlockRanges: { from: number; to: number }[];
  /** Per-widget parsed models collected during the walk (ADR-022 rule 14).
   * The single per-view source of truth for block widgets; read externally via
   * getBlockWidgetModel. */
  widgetModels: Record<string, unknown[]>;
  /** Last-known DOM focus, snapshotted at rebuild time so builders never
   * need a view reference. */
  focused: boolean;
  /** False while the budgeted parse has not yet covered the whole document
   * (huge notes at mount); the scheduler keeps rescheduling until true. */
  complete: boolean;
}
