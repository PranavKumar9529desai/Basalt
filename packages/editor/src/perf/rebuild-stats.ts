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
  /** Decoration ranges the collector emitted (all kinds). Growth here without
   *  a matching change on screen is the walk reconstructing ranges CM then
   *  discards as equal — the churn metric that per-keystroke timing cannot see. */
  ranges: 0,
  /** Widget-bearing ranges emitted (replace + point). Ratio against `toDom`
   *  separates "walk builds widgets" from "widget DOM actually rebuilt". */
  widgetRanges: 0,
  /** `BlockWidget.eq` calls CM resolved by reusing the existing DOM. */
  eqHits: 0,
  /** `BlockWidget.eq` calls that forced a redraw (`updateDOM` gets a chance
   *  to adopt after a miss, so a miss is not automatically a leak). */
  eqMisses: 0,
};

/** Account for document or line text materialized by a decoration walk. */
export function noteDocBytes(bytes: number): void {
  if (bytes > 0) rebuildStats.docBytesVisited += bytes;
}

/** DOM reuse ratio over a measurement window: `1 − toDom/widgets`.
 *  1.0 = every constructed widget reused its DOM; 0 = every widget rebuilt.
 *  Returns null when no widget was constructed (0/0 is not a result). */
export function widgetDomReuse(): number | null {
  if (rebuildStats.widgets === 0) return null;
  return 1 - rebuildStats.toDom / rebuildStats.widgets;
}

/** Identity hit rate over a measurement window: `hits/(hits+misses)`.
 *  Null when CM never compared a block widget (e.g. prose-only document). */
export function widgetEqHitRate(): number | null {
  const total = rebuildStats.eqHits + rebuildStats.eqMisses;
  if (total === 0) return null;
  return rebuildStats.eqHits / total;
}

export function resetRebuildStats(): void {
  // Keyed reset: a new counter cannot silently survive a measurement window.
  for (const key of Object.keys(rebuildStats) as (keyof typeof rebuildStats)[]) {
    rebuildStats[key] = 0;
  }
}
