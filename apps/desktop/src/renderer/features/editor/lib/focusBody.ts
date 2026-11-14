import type { EditorView } from "@codemirror/view";
import { bodyStart, renderModeFacet } from "@workspace/editor";

/**
 * Focus the note body. An anchor inside the hidden frontmatter block is
 * clamped to the first content position, so the caret can never sit behind
 * the Properties panel. Source mode shows the YAML and keeps its anchor.
 */
export function focusBodyAt(view: EditorView | null, anchor?: number): void {
  if (!view) return;
  const start =
    view.state.facet(renderModeFacet) === "source"
      ? 0
      : bodyStart(view.state.doc);
  const target = Math.max(anchor ?? 0, start);
  requestAnimationFrame(() => {
    // The inline title owns focus while it is being edited; a background
    // showTab focus must not steal the keystrokes meant for the title.
    const active =
      typeof document === "undefined"
        ? null
        : (document.activeElement as HTMLElement | null);
    if (
      active?.tagName === "INPUT" &&
      active.closest("[data-basalt-inline-title], [data-basalt-leaf-title]")
    ) {
      return;
    }
    // The document can change between the call and this frame.
    view.dispatch({
      selection: { anchor: Math.min(target, view.state.doc.length) },
    });
    view.focus();
  });
}
