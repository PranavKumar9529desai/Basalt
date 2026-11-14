import type { EditorView } from "@codemirror/view";
import { bodyStart } from "@workspace/editor";

/**
 * Focus the note body. An anchor inside the hidden frontmatter block is
 * clamped to the first content position, so the caret can never sit behind
 * the Properties panel.
 */
export function focusBodyAt(view: EditorView | null, anchor?: number): void {
  if (!view) return;
  const target = Math.max(anchor ?? 0, bodyStart(view.state.doc));
  requestAnimationFrame(() => {
    // The inline title owns focus while it is being edited; a background
    // showTab focus must not steal the keystrokes meant for the title.
    const active =
      typeof document === "undefined"
        ? null
        : (document.activeElement as HTMLElement | null);
    if (
      active?.tagName === "INPUT" &&
      active.closest("[data-basalt-inline-title]")
    ) {
      return;
    }
    view.dispatch({ selection: { anchor: target } });
    view.focus();
  });
}
