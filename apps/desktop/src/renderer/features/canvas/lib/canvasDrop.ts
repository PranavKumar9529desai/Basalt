/**
 * canvasDrop — registry of live canvas drop targets.
 *
 * The infinite canvas (ADR-028) is a ReactFlow pane per leaf. File-tree drags
 * run on pointer events (shared fileDnd session state), so the canvas's native
 * `onDrop` never sees them. Instead each mounted CanvasFlow
 * registers a handler here against its DOM element; the shared fileDnd layer
 * hit-tests the drop point against the registered panes and routes the drop
 * to the one under the cursor.
 *
 * Keyed by leafId with keyed unregister so closing one canvas can never clear
 * another's registration.
 */

import {
  getCanvasFeatureState,
  type CanvasFileDropPayload,
  type CanvasFileDropHandler,
} from "./canvasFeatureState";

export type { CanvasFileDropPayload, CanvasFileDropHandler };

/** Register a canvas pane as a file-drop target. Returns the unregister fn. */
export function registerCanvasFileDrop(
  leafId: string,
  dom: HTMLElement,
  handler: CanvasFileDropHandler,
): () => void {
  const registrations = getCanvasFeatureState()?.dropRegistrations;
  if (!registrations) return () => {};
  registrations.set(leafId, { dom, handler });
  return () => {
    if (registrations.get(leafId)?.handler === handler) {
      registrations.delete(leafId);
    }
  };
}

/** Route a drop at screen (x, y) to the canvas pane under it. Returns true if
 *  a pane accepted the drop. */
export function canvasFileDropAt(
  x: number,
  y: number,
  filePath: string,
): boolean {
  const registrations = getCanvasFeatureState()?.dropRegistrations;
  if (!registrations) return false;
  for (const { dom, handler } of registrations.values()) {
    const r = dom.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      handler({ x, y, filePath });
      return true;
    }
  }
  return false;
}
