/**
 * Counter for the live-preview pipeline (debug builds only). Answers the one
 * question per-keystroke timing cannot: does a keystroke re-walk the whole
 * document and re-construct block widgets, or does it map decorations and
 * leave the DOM alone?
 */
export const rebuildStats = {
  /** `buildPreviewState` executions. */
  builds: 0,
  /** Block-widget instances constructed by those builds. */
  widgets: 0,
  /** `WidgetType.toDOM` calls observed by the widget kernel. */
  toDom: 0,
};

export function resetRebuildStats(): void {
  rebuildStats.builds = 0;
  rebuildStats.widgets = 0;
  rebuildStats.toDom = 0;
}
