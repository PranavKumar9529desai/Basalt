/**
 * Counter for the live-preview pipeline (debug builds only). Answers the one
 * question per-keystroke timing cannot: does a keystroke re-walk the whole
 * document and re-construct block widgets, or does it map decorations and
 * leave the DOM alone?
 */
export const rebuildStats = {
  /** Preview build executions (windowed or document-wide). */
  builds: 0,
  /** Block-widget instances constructed by those builds. */
  widgets: 0,
  /** `WidgetType.toDOM` calls observed by the widget kernel. */
  toDom: 0,
  /** Syntax-tree nodes entered by a build. This is the metric that proves a
   *  build is window-scoped: it must not grow with document length. */
  nodesVisited: 0,
  /** Document bytes sliced by builds (`doc.sliceString` / line text reads). */
  docBytesVisited: 0,
  /** `sanitizeHtml` invocations (cache hits included). */
  sanitizeCalls: 0,
  /** `sanitizeHtml` DOMPurify runs (cache misses). */
  sanitizeMisses: 0,
};

export function resetRebuildStats(): void {
  rebuildStats.builds = 0;
  rebuildStats.widgets = 0;
  rebuildStats.toDom = 0;
  rebuildStats.nodesVisited = 0;
  rebuildStats.docBytesVisited = 0;
  rebuildStats.sanitizeCalls = 0;
  rebuildStats.sanitizeMisses = 0;
}
