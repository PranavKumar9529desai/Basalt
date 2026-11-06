/**
 * fileDnd/useFileDrag — pointer-drag source for file-tree rows.
 *
 * Mirrors the tab-DnD hook (features/tabs/hooks/useTabDnD.ts): a real drag
 * starts only after the pointer travels past DRAG_THRESHOLD_PX (plain clicks
 * stay clicks and open the note as usual). Window-level move/up listeners
 * outlive the tree row, so the drag survives leaving the tree and landing on
 * any pane — the drop is resolved by `dispatchFileDrop` at pointerup.
 */
import { useCallback, useSyncExternalStore } from "react";
import type { DraggedFile, FlatTreeNode } from "../../features/vault";
import { dispatchFileDrop } from "./drop";
import {
  DRAG_THRESHOLD_PX,
  cancelPointerSession,
  draggedFile,
  getSnapshot,
  notify,
  pendingPointer,
  sessionCleanup,
  setCursor,
  setDraggedFile,
  setPendingPointer,
  setSessionCleanup,
  subscribe,
  swallowClickAfterDrag,
} from "./state";

export function useFileDrag() {
  const isDraggingFile = useSyncExternalStore(subscribe, getSnapshot);

  const handleFilePointerDown = useCallback(
    (node: FlatTreeNode, event: React.PointerEvent) => {
      if (event.button !== 0) return;
      if (draggedFile || pendingPointer) return;
      if (sessionCleanup) {
        cancelPointerSession();
        return;
      }
      const file: DraggedFile = {
        path: node.path,
        name: node.name,
      };
      setPendingPointer({
        file,
        startX: event.clientX,
        startY: event.clientY,
      });

      const onPointerMove = (e: globalThis.PointerEvent) => {
        if (!pendingPointer) return;
        if (!draggedFile) {
          const dx = e.clientX - pendingPointer.startX;
          const dy = e.clientY - pendingPointer.startY;
          if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) {
            return;
          }
          setDraggedFile(pendingPointer.file);
        }
        setCursor({ x: e.clientX, y: e.clientY });
        notify();
      };

      const onPointerUp = (e: globalThis.PointerEvent) => {
        if (!pendingPointer) return;
        const wasDragging = draggedFile !== null;
        if (wasDragging) {
          const file = draggedFile!;
          setCursor({ x: e.clientX, y: e.clientY });
          notify();
          dispatchFileDrop(file, e.clientX, e.clientY);
          // A real drag ends in pointerup, after which the browser fires a
          // `click` on whatever is under the cursor — swallow it so a drop
          // does not also open/select the target (or the tree row).
          window.addEventListener("click", swallowClickAfterDrag, {
            capture: true,
            once: true,
          });
        }
        cancelPointerSession();
      };

      const onPointerCancel = () => {
        if (pendingPointer) cancelPointerSession();
      };

      const onWindowBlur = () => {
        if (pendingPointer) cancelPointerSession();
      };

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape" && pendingPointer) cancelPointerSession();
      };

      // Prevent text selection while a drag is in flight (WebKit selects on
      // move otherwise).
      const onSelectStart = (e: Event) => {
        if (draggedFile) e.preventDefault();
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerCancel);
      window.addEventListener("blur", onWindowBlur);
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("selectstart", onSelectStart);
      setSessionCleanup(() => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onPointerCancel);
        window.removeEventListener("blur", onWindowBlur);
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("selectstart", onSelectStart);
        // Post-drag click swallower: `once` clears it on the first click, but a
        // drag that ends without one would otherwise keep a capture-phase
        // listener alive on window.
        window.removeEventListener("click", swallowClickAfterDrag, {
          capture: true,
        });
      });
    },
    [],
  );

  return { isDraggingFile, handleFilePointerDown };
}
