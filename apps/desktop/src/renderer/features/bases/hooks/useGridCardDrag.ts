import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { DisposableStore } from "@workspace/utils";
import {
  advanceDragSession,
  createPendingDragSession,
  isCardControlTarget,
  orderItemsByPaths,
  samePathOrder,
  type ActiveGridDrag,
  type GridDragItem,
} from "../lib/gridDrag";

export type { ActiveGridDrag, GridDragItem } from "../lib/gridDrag";

/** Options for {@link useGridCardDrag}. */
export interface UseGridCardDragOptions<T extends GridDragItem> {
  items: readonly T[];
  gridContainerRef: RefObject<HTMLElement | null>;
  fallbackWidth: number;
  fallbackHeight: number;
  allowReorder?: boolean;
  onReorder?: (orderedPaths: string[]) => void;
  onMoveToFolder?: (sourcePath: string, targetFolderPath: string) => void;
}

function swallowClickAfterDrag(event: MouseEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

/**
 * Thresholded pointer drag-to-reorder and magnetic folder-drop state for a
 * virtualized card grid.
 */
export function useGridCardDrag<T extends GridDragItem>({
  items,
  gridContainerRef,
  fallbackWidth,
  fallbackHeight,
  allowReorder = false,
  onReorder,
  onMoveToFolder,
}: UseGridCardDragOptions<T>) {
  const [dragState, setDragState] = useState<ActiveGridDrag | null>(null);
  const [overrideOrder, setOverrideOrder] = useState<{ baseKey: string; paths: string[] } | null>(
    null,
  );
  const sessionCleanupRef = useRef<(() => void) | null>(null);
  const clickSwallowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const onMoveToFolderRef = useRef(onMoveToFolder);
  onMoveToFolderRef.current = onMoveToFolder;

  useEffect(() => {
    return () => {
      sessionCleanupRef.current?.();
      sessionCleanupRef.current = null;
      if (clickSwallowTimerRef.current !== null) {
        clearTimeout(clickSwallowTimerRef.current);
        clickSwallowTimerRef.current = null;
      }
      window.removeEventListener("click", swallowClickAfterDrag, true);
    };
  }, []);

  const itemsByPath = useMemo(() => new Map(items.map((item) => [item.path, item])), [items]);
  const itemsByPathRef = useRef(itemsByPath);
  itemsByPathRef.current = itemsByPath;

  const itemsPropKey = useMemo(() => items.map((item) => item.path).join("\u0000"), [items]);
  const effectiveCommittedOrder =
    allowReorder && overrideOrder !== null && overrideOrder.baseKey === itemsPropKey
      ? overrideOrder.paths
      : null;

  const orderedItems = useMemo(() => {
    const activeOrder = dragState?.liveOrder ?? effectiveCommittedOrder;
    return activeOrder ? orderItemsByPaths(items, activeOrder, itemsByPath) : items;
  }, [dragState?.liveOrder, effectiveCommittedOrder, items, itemsByPath]);

  const orderedPathsRef = useRef<string[]>([]);
  orderedPathsRef.current = orderedItems.map((item) => item.path);

  const handleCardPointerDown = useCallback(
    (item: T, event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || isCardControlTarget(event.target, event.currentTarget)) return;
      if (!allowReorder && (!onMoveToFolderRef.current || item.is_folder)) return;

      sessionCleanupRef.current?.();
      const baseOrder = orderedPathsRef.current.slice();
      const session = createPendingDragSession(
        item,
        event.clientX,
        event.clientY,
        event.currentTarget.getBoundingClientRect(),
        fallbackWidth,
        fallbackHeight,
        baseOrder,
      );

      const finishSession = () => {
        sessionCleanupRef.current?.();
        sessionCleanupRef.current = null;
      };

      const onPointerMove = (moveEvent: globalThis.PointerEvent) => {
        const next = advanceDragSession(
          session,
          moveEvent,
          gridContainerRef.current,
          itemsByPathRef.current,
          allowReorder,
          Boolean(onMoveToFolderRef.current),
        );
        if (next) setDragState(next);
      };

      const onPointerUp = () => {
        const { active, dropTargetPath, liveOrder } = session;
        finishSession();
        setDragState(null);
        if (!active) return;

        // Swallow the synthetic click emitted after pointerup so dropping does
        // not also open the note or folder underneath the pointer.
        window.addEventListener("click", swallowClickAfterDrag, { capture: true, once: true });
        if (clickSwallowTimerRef.current !== null) clearTimeout(clickSwallowTimerRef.current);
        clickSwallowTimerRef.current = setTimeout(() => {
          clickSwallowTimerRef.current = null;
          window.removeEventListener("click", swallowClickAfterDrag, true);
        }, 0);

        if (!session.isFolder && dropTargetPath) {
          onMoveToFolderRef.current?.(session.sourcePath, dropTargetPath);
          return;
        }
        if (allowReorder && !samePathOrder(liveOrder, baseOrder)) {
          setOverrideOrder({ baseKey: itemsPropKey, paths: liveOrder });
          onReorderRef.current?.(liveOrder);
        }
      };

      const onCancel = () => {
        finishSession();
        setDragState(null);
      };
      const disposables = new DisposableStore();
      const listeners: Array<readonly [keyof WindowEventMap, EventListener]> = [
        ["pointermove", onPointerMove as EventListener],
        ["pointerup", onPointerUp],
        ["pointercancel", onCancel],
        ["blur", onCancel],
        ["keydown", ((e: KeyboardEvent) => e.key === "Escape" && onCancel()) as EventListener],
        ["selectstart", (e: Event) => session.active && e.preventDefault()],
      ];
      for (const [type, listener] of listeners) disposables.addEventListener(window, type, listener);
      sessionCleanupRef.current = () => disposables.dispose();
    },
    [allowReorder, fallbackHeight, fallbackWidth, gridContainerRef, itemsPropKey],
  );

  return { orderedItems, itemsByPath, dragState, handleCardPointerDown };
}
