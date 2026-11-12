/**
 * Shared test helper: dispatch text through the editor's installed
 * `inputHandler` facet, i.e. the same path a real keystroke takes.
 *
 * Lives here because two suites drive typing through the input engine
 * (delimiter auto-pairing and the multi-line highlight probe).
 */
import { EditorView } from "@codemirror/view";

/** Returns true when an installed handler claimed the input. */
export function simulateInput(view: EditorView, text: string): boolean {
  for (const handler of view.state.facet(EditorView.inputHandler)) {
    const sel = view.state.selection.main;
    const handled = handler(view, sel.from, sel.to, text, () => {
      throw new Error("Default insert called");
    });
    if (handled) return true;
  }
  return false;
}
