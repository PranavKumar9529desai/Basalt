import type { EditorView } from "@codemirror/view";
import { bodyStart, renderModeFacet } from "@workspace/editor";

/**
 * Focus the note body. An anchor inside the hidden frontmatter block is
 * clamped to the first content position, so the caret can never sit behind
 * the Properties panel. Source mode shows the YAML and keeps its anchor.
 *
 * A background focus (showTab) yields to a title being edited. An explicit
 * title submit passes `force` because its input is still active when React
 * commits the rename — without it the caret stays in the title.
 */
export function focusBodyAt(
  view: EditorView | null,
  anchor?: number,
  force = false,
): void {
  if (!view) return;
  const start =
    view.state.facet(renderModeFacet) === "source"
      ? 0
      : bodyStart(view.state.doc);
  const target = Math.max(anchor ?? 0, start);
  requestAnimationFrame(() => {
    const active =
      typeof document === "undefined"
        ? null
        : (document.activeElement as HTMLElement | null);
    if (
      !force &&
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
