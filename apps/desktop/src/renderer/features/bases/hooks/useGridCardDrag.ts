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
  hitTestGridCard,
  isCardControlTarget,
  orderItemsByPaths,
  reorderPaths,
  samePathOrder,
} from "../lib/gridDrag";

const DRAG_THRESHOLD_PX = 6;

/** Minimal item shape required by {@link useGridCardDrag}. */
export interface GridDragItem {
  path: string;
  is_folder?: boolean;
}

/** Snapshot of an active pointer drag over the card grid. */
export interface ActiveGridDrag {
  sourcePath: string;
  isFolder: boolean;
  currentX: number;
  currentY: number;
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
  dropTargetPath: string | null;
  liveOrder: string[];
}

interface PendingDragSession extends Omit<ActiveGridDrag, "currentX" | "currentY"> {
  startX: number;
  startY: number;
  active: boolean;
}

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
      const cardRect = event.currentTarget.getBoundingClientRect();
      const hasCardRect = cardRect.width > 0 && cardRect.height > 0;
      const baseOrder = orderedPathsRef.current.slice();
      const session: PendingDragSession = {
        sourcePath: item.path,
        isFolder: Boolean(item.is_folder),
        startX: event.clientX,
        startY: event.clientY,
        offsetX: hasCardRect ? event.clientX - cardRect.left : event.clientX,
        offsetY: hasCardRect ? event.clientY - cardRect.top : event.clientY,
        width: hasCardRect ? cardRect.width : fallbackWidth,
        height: hasCardRect ? cardRect.height : fallbackHeight,
        active: false,
        dropTargetPath: null,
        liveOrder: baseOrder,
      };

      const finishSession = () => {
        sessionCleanupRef.current?.();
        sessionCleanupRef.current = null;
      };

      const onPointerMove = (moveEvent: globalThis.PointerEvent) => {
        if (!session.active) {
          const dx = moveEvent.clientX - session.startX;
          const dy = moveEvent.clientY - session.startY;
          if (dx * dx + dy * dy <= DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) return;
          session.active = true;
        }

        const hoveredKey = hitTestGridCard(
          gridContainerRef.current,
          session.sourcePath,
          moveEvent.clientX,
          moveEvent.clientY,
          moveEvent.target,
        );
        const hoveredItem = hoveredKey ? itemsByPathRef.current.get(hoveredKey) : undefined;

        if (!session.isFolder && hoveredItem?.is_folder && onMoveToFolderRef.current) {
          session.dropTargetPath = hoveredItem.path;
        } else {
          session.dropTargetPath = null;
          if (allowReorder && hoveredItem) {
            session.liveOrder = reorderPaths(session.liveOrder, session.sourcePath, hoveredItem.path);
          }
        }

        setDragState({
          sourcePath: session.sourcePath,
          isFolder: session.isFolder,
          currentX: moveEvent.clientX,
          currentY: moveEvent.clientY,
          offsetX: session.offsetX,
          offsetY: session.offsetY,
          width: session.width,
          height: session.height,
          dropTargetPath: session.dropTargetPath,
          liveOrder: session.liveOrder,
        });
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
      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === "Escape") onCancel();
      };
      const onSelectStart = (selectEvent: Event) => {
        if (session.active) selectEvent.preventDefault();
      };

      const disposables = new DisposableStore();
      const listeners: Array<readonly [keyof WindowEventMap, EventListener]> = [
        ["pointermove", onPointerMove as EventListener],
        ["pointerup", onPointerUp],
        ["pointercancel", onCancel],
        ["blur", onCancel],
        ["keydown", onKeyDown as EventListener],
        ["selectstart", onSelectStart],
      ];
      for (const [type, listener] of listeners) {
        disposables.addEventListener(window, type, listener);
      }

      sessionCleanupRef.current = () => disposables.dispose();
    },
    [allowReorder, fallbackHeight, fallbackWidth, gridContainerRef, itemsPropKey],
  );

  return { orderedItems, itemsByPath, dragState, handleCardPointerDown };
}
