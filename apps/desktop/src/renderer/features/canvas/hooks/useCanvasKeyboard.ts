// Canvas DOM keyboard wiring:
// - Ctrl/Cmd+S + the global basalt:save-active event → saveNow.
// - Ctrl/Cmd+C / Ctrl/Cmd+V on a focused pane → the scene clipboard
//   (canvas-snapshot copy/paste; degrades to OS text/image/URI intake).
// - Pane click (capture) focuses the container so the keydown handlers see
//   a target inside it — except editable targets (URL input, card editor)
//   which keep their own focus.
//
// Window capture handlers so the pane works even when focus sits on a
// non-editable element (WebKitGTK emits no native copy/paste events then).

import { useEffect } from "react";
import type { RefObject } from "react";
import type { CanvasScene } from "../lib/scene";
import { isEditableTarget } from "../lib/clipboard";

export interface UseCanvasKeyboardOptions {
  scene: CanvasScene;
  containerRef: RefObject<HTMLDivElement | null>;
}

export function useCanvasKeyboard({
  scene,
  containerRef,
}: UseCanvasKeyboardOptions) {
  // Save: Ctrl+S / Cmd+S and global save actions
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        scene.saveNow();
      }
    };
    const handleCustomSave = () => {
      scene.saveNow();
    };
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("basalt:save-active", handleCustomSave);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("basalt:save-active", handleCustomSave);
    };
  }, [scene]);

  // Copy/paste: snapshot copy + paste (canvas-first, OS fallback)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const key = e.key.toLowerCase();
      if (key !== "c" && key !== "v") return;

      const dom = containerRef.current;
      if (!dom || !dom.contains(e.target as Node | null)) return;
      if (isEditableTarget(e.target)) return;

      e.preventDefault();
      e.stopPropagation();
      if (key === "c") scene.clipboard.copy();
      else void scene.clipboard.paste();
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [scene, containerRef]);

  // Clicking the pane focuses the container (capture phase) so the
  // keydown copy/paste handler above sees a target inside it.
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const dom = containerRef.current;
      if (!dom) return;
      if (!(e.target instanceof Node) || !dom.contains(e.target)) return;
      if (isEditableTarget(e.target)) return;
      dom.focus();
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [containerRef]);
}
