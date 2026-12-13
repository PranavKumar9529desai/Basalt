import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { prefersReducedMotion } from "@workspace/ui/lib/reducedMotion";
import {
  advanceDragSession,
  attachGridDragListeners,
  clearClickSwallow,
  computeEdgeScrollVelocity,
  createPendingDragSession,
  isCardControlTarget,
  orderItemsByPaths,
  resolveGridDropOutcome,
  scheduleClickSwallow,
  snapshotGridCards,
  type ActiveGridDrag,
  type FolderDropZoneAxis,
  type GridDragItem,
  type GridRect,
  type PendingDragSession,
  type SettlingGridDrag,
  type VirtualGridLayout,
} from "../lib/gridDrag";
import { pathForRowKey, rowKey } from "../lib/rowIdentity";

const SETTLE_FALLBACK_MS = 240;

export type { ActiveGridDrag, GridDragItem, SettlingGridDrag } from "../lib/gridDrag";

/** Options for {@link useGridCardDrag}. */
export interface UseGridCardDragOptions<T extends GridDragItem> {
  items: readonly T[];
  gridContainerRef: RefObject<HTMLElement | null>;
  scrollContainerRef?: RefObject<HTMLElement | null>;
  virtualLayout?: Omit<VirtualGridLayout, "getOrigin">;
  fallbackWidth: number;
  fallbackHeight: number;
  /**
   * Manual order is active: a completed drag applies locally even without an
   * `onReorder` owner. Supplying `onReorder` enables reorder drops in any sort
   * mode so the owner can switch to manual order and persist the snapshot.
   */
  allowReorder?: boolean;
  onReorder?: (orderedPaths: string[]) => void;
  onMoveToFolder?: (sourcePath: string, targetFolderPath: string) => void;
  onMoveSelectedToFolder?: (sourcePaths: string[], targetFolderPath: string) => void;
  selectedPaths?: string[];
  /** Cards read the folder zone on both axes; list rows only across their height. */
  folderZoneAxis?: FolderDropZoneAxis;
}

/**
 * Thresholded pointer drag-to-reorder and magnetic folder-drop state for a
 * virtualized card grid.
 */
export function useGridCardDrag<T extends GridDragItem>({
  items,
  gridContainerRef,
  scrollContainerRef,
  virtualLayout,
  fallbackWidth,
  fallbackHeight,
  allowReorder = false,
  onReorder,
  onMoveToFolder,
  onMoveSelectedToFolder,
  selectedPaths = [],
  folderZoneAxis = "both",
}: UseGridCardDragOptions<T>) {
  const [dragState, setDragState] = useState<ActiveGridDrag | null>(null);
  const [settlingDrag, setSettlingDrag] = useState<SettlingGridDrag | null>(null);
  const [overrideOrder, setOverrideOrder] = useState<{ baseKey: string; paths: string[] } | null>(
    null,
  );
  const sessionCleanupRef = useRef<(() => void) | null>(null);
  const autoScrollStopRef = useRef<(() => void) | null>(null);
  const clickSwallowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleRafRef = useRef<number | null>(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const onMoveToFolderRef = useRef(onMoveToFolder);
  onMoveToFolderRef.current = onMoveToFolder;
  const onMoveSelectedToFolderRef = useRef(onMoveSelectedToFolder);
  onMoveSelectedToFolderRef.current = onMoveSelectedToFolder;

  const clearSettlingDrag = useCallback(() => {
    if (settleRafRef.current !== null) {
      cancelAnimationFrame(settleRafRef.current);
      settleRafRef.current = null;
    }
    if (settleTimerRef.current !== null) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    setSettlingDrag(null);
  }, []);

  useEffect(() => {
    return () => {
      sessionCleanupRef.current?.();
      sessionCleanupRef.current = null;
      autoScrollStopRef.current?.();
      autoScrollStopRef.current = null;
      clearClickSwallow(clickSwallowTimerRef);
      if (settleRafRef.current !== null) {
        cancelAnimationFrame(settleRafRef.current);
        settleRafRef.current = null;
      }
      if (settleTimerRef.current !== null) {
        clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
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

  const virtualLayoutRef = useRef<VirtualGridLayout | undefined>(undefined);
  virtualLayoutRef.current =
    virtualLayout && scrollContainerRef
      ? {
          ...virtualLayout,
          getOrigin: () => {
            const el = scrollContainerRef.current;
            if (!el) return { left: 0, top: 0, scrollTop: 0 };
            const rect = el.getBoundingClientRect();
            return { left: rect.left, top: rect.top, scrollTop: el.scrollTop };
          },
        }
      : undefined;

  const canReorder = allowReorder || onReorder !== undefined;

  const handleCardPointerDown = useCallback(
    (item: T, event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || isCardControlTarget(event.target, event.currentTarget)) return;
      if (item.row_id && item.row_id !== item.path) return;
      if (!canReorder && !onMoveToFolderRef.current) return;

      sessionCleanupRef.current?.();
      clearSettlingDrag();
      const baseOrder = orderedPathsRef.current.slice();
      const movingPaths = selectedPaths.includes(rowKey(item))
        ? selectedPaths.map((key) => pathForRowKey(items, key))
        : [item.path];
      const session = createPendingDragSession(
        item,
        event.clientX,
        event.clientY,
        event.currentTarget.getBoundingClientRect(),
        fallbackWidth,
        fallbackHeight,
        baseOrder,
        virtualLayoutRef.current ? [] : snapshotGridCards(gridContainerRef.current),
        movingPaths,
      );

      let autoScrollRaf: number | null = null;
      let lastPointer = { clientX: event.clientX, clientY: event.clientY };
      let lastActiveDrag: ActiveGridDrag | null = null;

      const stopAutoScroll = () => {
        if (autoScrollRaf !== null) {
          cancelAnimationFrame(autoScrollRaf);
          autoScrollRaf = null;
        }
      };
      autoScrollStopRef.current?.();
      autoScrollStopRef.current = stopAutoScroll;

      const stepAutoScroll = () => {
        autoScrollRaf = null;
        const scrollEl = scrollContainerRef?.current;
        if (!scrollEl || !session.active) return;
        const rect = scrollEl.getBoundingClientRect();
        const velocity = computeEdgeScrollVelocity(
          lastPointer.clientY,
          rect.top,
          rect.bottom,
        );
        if (velocity === 0) return;
        const prevTop = scrollEl.scrollTop;
        scrollEl.scrollTop += velocity;
        if (scrollEl.scrollTop !== prevTop) {
          const next = advanceDragSession(
            session,
            lastPointer,
            itemsByPathRef.current,
            canReorder,
            Boolean(onMoveToFolderRef.current),
            folderZoneAxis,
            virtualLayoutRef.current,
          );
          if (next) {
            lastActiveDrag = next;
            setDragState(next);
          }
        }
        autoScrollRaf = requestAnimationFrame(stepAutoScroll);
      };

      const finishSession = () => {
        stopAutoScroll();
        autoScrollStopRef.current = null;
        sessionCleanupRef.current?.();
        sessionCleanupRef.current = null;
      };

      const onPointerMove = (moveEvent: globalThis.PointerEvent) => {
        lastPointer = { clientX: moveEvent.clientX, clientY: moveEvent.clientY };
        const next = advanceDragSession(
          session,
          moveEvent,
          itemsByPathRef.current,
          canReorder,
          Boolean(onMoveToFolderRef.current),
          folderZoneAxis,
          virtualLayoutRef.current,
        );
        if (next) {
          lastActiveDrag = next;
          setDragState(next);
          const scrollEl = scrollContainerRef?.current;
          if (scrollEl && autoScrollRaf === null) {
            const rect = scrollEl.getBoundingClientRect();
            if (computeEdgeScrollVelocity(moveEvent.clientY, rect.top, rect.bottom) !== 0) {
              autoScrollRaf = requestAnimationFrame(stepAutoScroll);
            }
          }
        }
      };

      const beginFolderSettle = (
        settledSession: PendingDragSession,
        targetPathForRect: string,
      ) => {
        if (prefersReducedMotion()) return;
        const fromX = lastActiveDrag
          ? lastActiveDrag.currentX + lastActiveDrag.magneticX
          : lastPointer.clientX;
        const fromY = lastActiveDrag
          ? lastActiveDrag.currentY + lastActiveDrag.magneticY
          : lastPointer.clientY;
        const readTargetRect = (): GridRect => {
          const container = gridContainerRef.current;
          if (container) {
            const cells = container.querySelectorAll<HTMLElement>("[data-grid-card-key]");
            for (const cell of cells) {
              if (cell.dataset.gridCardKey === targetPathForRect) {
                const rect = cell.getBoundingClientRect();
                if (rect.width > 0 && rect.height > 0) {
                  return {
                    left: rect.left,
                    top: rect.top,
                    width: rect.width,
                    height: rect.height,
                  };
                }
              }
            }
          }
          return settledSession.sourceRect;
        };

        const initialRect = readTargetRect();
        setSettlingDrag({
          sourcePath: settledSession.sourcePath,
          isFolder: settledSession.isFolder,
          movingCount: settledSession.movingCount,
          fromX,
          fromY,
          grabX: settledSession.grabX,
          grabY: settledSession.grabY,
          targetRect: initialRect,
        });
        settleRafRef.current = requestAnimationFrame(() => {
          settleRafRef.current = null;
          const updatedRect = readTargetRect();
          if (
            updatedRect.left !== initialRect.left ||
            updatedRect.top !== initialRect.top ||
            updatedRect.width !== initialRect.width ||
            updatedRect.height !== initialRect.height
          ) {
            setSettlingDrag((prev) =>
              prev && prev.sourcePath === settledSession.sourcePath
                ? { ...prev, targetRect: updatedRect }
                : prev,
            );
          }
        });
        settleTimerRef.current = setTimeout(() => {
          settleTimerRef.current = null;
          setSettlingDrag(null);
        }, SETTLE_FALLBACK_MS);
      };

      const onPointerUp = () => {
        const wasActive = session.active;
        finishSession();
        if (!wasActive) {
          setDragState(null);
          return;
        }

        scheduleClickSwallow(clickSwallowTimerRef);
        const outcome = resolveGridDropOutcome(session, baseOrder, canReorder);
        if (!outcome) {
          setDragState(null);
          return;
        }
        if (outcome.kind === "move") {
          beginFolderSettle(session, outcome.targetFolderPath);
          setDragState(null);
          if (outcome.paths.length > 1 && onMoveSelectedToFolderRef.current) {
            onMoveSelectedToFolderRef.current(outcome.paths, outcome.targetFolderPath);
          } else {
            onMoveToFolderRef.current?.(session.sourcePath, outcome.targetFolderPath);
          }
          return;
        }
        if (allowReorder) {
          setOverrideOrder({ baseKey: itemsPropKey, paths: outcome.nextOrder });
        }
        onReorderRef.current?.(outcome.nextOrder);
        setDragState(null);
      };

      const onCancel = () => {
        finishSession();
        setDragState(null);
      };
      sessionCleanupRef.current = attachGridDragListeners(
        session,
        onPointerMove,
        onPointerUp,
        onCancel,
      );
    },
    [
      allowReorder,
      canReorder,
      clearSettlingDrag,
      fallbackHeight,
      fallbackWidth,
      folderZoneAxis,
      gridContainerRef,
      items,
      itemsPropKey,
      scrollContainerRef,
      selectedPaths,
    ],
  );

  return {
    orderedItems,
    itemsByPath,
    dragState,
    settlingDrag,
    clearSettlingDrag,
    handleCardPointerDown,
  };
}
