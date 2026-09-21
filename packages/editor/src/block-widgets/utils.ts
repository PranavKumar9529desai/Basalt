import type { EditorView } from "@codemirror/view";

/**
 * Escape the HTML-significant characters for text placed in attribute values
 * and text nodes. The one copy shared by every DOM-html emitter in this
 * package (block widgets, task rows, tables, math errors).
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Notify CodeMirror that a widget's DOM has changed size (e.g. after async
 * content loads). CM caches widget heights internally; without this call the
 * document layout stays stale and content below the widget overlaps.
 *
 * Safe to call multiple times — CM deduplicates via its measurement queue.
 */
export function notifyEditorOfSizeChange(
  _element: HTMLElement,
  view: EditorView,
): void {
  view.requestMeasure();
}
