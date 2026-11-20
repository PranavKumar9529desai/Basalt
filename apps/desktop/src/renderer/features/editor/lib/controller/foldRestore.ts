import { foldedRanges, unfoldAll } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import { captureFoldInfo, foldEffectsFor, type FoldInfo } from "@workspace/editor";

/**
 * Apply a document's remembered folds to a live view.
 *
 * `showTab` pre-applies the memento straight onto the `EditorState`. Re-running
 * unfold/refold here would discard and rebuild the same decoration set on
 * every first open; only reconcile when the live folds differ.
 */
export function restoreFoldsInView(
  view: EditorView,
  info: FoldInfo | undefined,
): void {
  if (!info) {
    if (foldedRanges(view.state).size > 0) unfoldAll(view);
    return;
  }
  if (view.state.doc.lines !== info.lines) return;

  const current = captureFoldInfo(view.state);
  const same =
    current.lines === info.lines &&
    current.folds.length === info.folds.length &&
    current.folds.every(
      (fold, index) =>
        fold.from === info.folds[index].from &&
        fold.to === info.folds[index].to,
    );
  if (same) return;

  if (foldedRanges(view.state).size > 0) unfoldAll(view);
  const effects = foldEffectsFor(view.state, info);
  if (effects.length > 0) view.dispatch({ effects });
}
