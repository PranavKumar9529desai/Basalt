// Canvas DOM keyboard wiring:
// - Ctrl/Cmd+S + the global basalt:save-active event → saveNow.
// - Ctrl/Cmd+C / Ctrl/Cmd+V on a focused pane → the scene clipboard
//   (canvas-snapshot copy/paste; degrades to OS text/image/URI intake).
// - Pane click (capture) focuses the container so the keydown handlers see
//   a target inside it — except editable targets (URL input, card editor)
//   which keep their own focus.
//
// Window capture handlers so the pane works even when focus sits on a
// non-editable element, where the browser fires no copy/paste on its own.

import { isEditableTarget } from "@workspace/utils";
import { useEffect, useRef, type RefObject } from "react";
import type { CanvasScene } from "../lib/scene";


function useEventListener<T extends Event = Event>(
  target: EventTarget | null,
  type: string,
  listener: (event: T) => void,
  options?: AddEventListenerOptions,
): void {
  const listenerRef = useRef(listener);
  listenerRef.current = listener;
  const capture = options?.capture ?? false;
  const passive = options?.passive;
  const once = options?.once;
  useEffect(() => {
    if (!target) return;
    const handler = (event: Event) => listenerRef.current(event as T);
    target.addEventListener(type, handler, { capture, passive, once });
    return () => {
      target.removeEventListener(type, handler, { capture });
    };
  }, [target, type, capture, passive, once]);
}

export interface UseCanvasKeyboardOptions {
  scene: CanvasScene;
  containerRef: RefObject<HTMLDivElement | null>;
}

export function useCanvasKeyboard({
  scene,
  containerRef,
}: UseCanvasKeyboardOptions) {
  // Save: Ctrl+S / Cmd+S and global save actions.
  useEventListener<KeyboardEvent>(
    typeof window === "undefined" ? null : window,
    "keydown",
    (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        e.stopPropagation();
        scene.saveNow();
      }
    },
    { capture: true },
  );

  useEventListener(
    typeof window === "undefined" ? null : window,
    "basalt:save-active",
    () => scene.saveNow(),
  );

  // Copy/paste: snapshot copy + paste (canvas-first, OS fallback)
  useEventListener<KeyboardEvent>(
    typeof window === "undefined" ? null : window,
    "keydown",
    (e) => {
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
    },
    { capture: true },
  );

  // Clicking the pane focuses the container (capture phase) so the
  // keydown copy/paste handler above sees a target inside it.
  useEventListener<PointerEvent>(
    typeof window === "undefined" ? null : window,
    "pointerdown",
    (e) => {
      const dom = containerRef.current;
      if (!dom) return;
      if (!(e.target instanceof Node) || !dom.contains(e.target)) return;
      if (isEditableTarget(e.target)) return;
      dom.focus();
    },
    { capture: true },
  );
}
