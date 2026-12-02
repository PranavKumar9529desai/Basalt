/**
 * CM6's `EditorState.create` parse has a hard 20 ms budget, and
 * `livePreviewField.create` reads `syntaxTree(state)` synchronously. Under
 * full-suite CPU contention that tree can stop mid-document, so decorations
 * (and the widget DOM they render) come from a partial tree. This finishes the
 * parse and rebuilds the preview field; `ensureSyntaxTree` alone only advances
 * the parse context and leaves the cached field alone.
 */
import { ensureSyntaxTree, forceParsing } from "@codemirror/language";
import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { rebuildPreview } from "../../src/preview/live-preview";

/**
 * Finish the state's parse before an `EditorView` is constructed. ViewPlugin
 * constructors (task checkboxes, inline decorations, fold indicators) read the
 * tree at construction time; a rebuild after mount cannot reach them.
 */
export function ensureCompleteParse(state: EditorState): void {
  if (!ensureSyntaxTree(state, state.doc.length, 10_000)) {
    throw new Error(
      `[ensureCompleteParse] Lezer parse did not reach end of document: ${JSON.stringify(state.doc.toString())}`,
    );
  }
}

export function forceCompleteParse(view: EditorView): void {
  if (!forceParsing(view, view.state.doc.length, 10_000)) {
    throw new Error(
      `[forceCompleteParse] Lezer parse did not reach end of document: ${JSON.stringify(view.state.doc.toString())}`,
    );
  }
  view.dispatch({ effects: rebuildPreview.of(null) });
}
