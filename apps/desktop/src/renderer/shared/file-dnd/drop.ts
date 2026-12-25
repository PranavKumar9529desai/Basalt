/**
 * fileDnd/drop — resolve where a file-tree drop lands and execute it.
 *
 * Cross-feature orchestration (shared layer): the drop target is decided at
 * pointerup by hit-testing the element under the cursor, then routed to the
 * owning feature — an editor pane (wikilink at the caret), the canvas (a
 * new file node), or a drawing (a linked card). Receivers are looked up at
 * execution time via a lazy dynamic import, so @xyflow/react is never
 * pulled into the startup bundle.
 */
import type { EditorView } from "@codemirror/view";
import { elementAtPoint } from "@workspace/ui/lib/dom-hit";
import type { DraggedFile } from "../../features/vault";

/** CM6's root view element carries the `.cm-editor` class; matching it back
 *  to the registry entry whose view owns that element resolves the pane. */
async function findEditorView(cm: Element): Promise<EditorView | null> {
  const { getEditorControllerRegistry } = await import("../../features/editor");
  let found: EditorView | null = null;
  getEditorControllerRegistry()?.forEach((controller) => {
    if (found) return;
    if (controller.getView()?.dom === cm) found = controller.getView();
  });
  return found;
}

/** Note name without the `.md`/`.canvas` extension — the wikilink target. */
function wikiLinkText(file: DraggedFile): string {
  return file.name.replace(/\.(md|canvas)$/i, "") || file.name;
}

function insertWikiLink(view: EditorView, file: DraggedFile): void {
  const insert = `[[${wikiLinkText(file)}]]`;
  view.dispatch({
    changes: { from: view.state.selection.main.head, insert },
  });
  view.focus();
}

/** Resolve and execute a drop at screen (x, y). Returns true if handled. */
export async function dispatchFileDrop(
  file: DraggedFile,
  x: number,
  y: number,
): Promise<boolean> {
  const el = elementAtPoint(x, y);
  if (!el) return false;

  const cm = el.closest(".cm-editor");
  if (cm) {
    const view = await findEditorView(cm);
    if (view) {
      insertWikiLink(view, file);
      return true;
    }
    return false;
  }

  if (el.closest(".react-flow")) {
    // Lazy: load @xyflow (canvas) only when a drop actually claims it.
    const { canvasFileDropAt } = await import("../../features/canvas");
    return canvasFileDropAt(x, y, file.path);
  }

  if (el.closest(".basalt-drawing")) {
    const { drawingFileDrop } = await import("../../features/drawing");
    return drawingFileDrop(file.path);
  }

  return false;
}
