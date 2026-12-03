import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import {
  advanceDragSession,
  attachGridDragListeners,
  clearClickSwallow,
  createPendingDragSession,
  isCardControlTarget,
  orderItemsByPaths,
  resolveGridDropOutcome,
  scheduleClickSwallow,
  snapshotGridCards,
  type ActiveGridDrag,
  type FolderDropZoneAxis,
  type GridDragItem,
} from "../lib/gridDrag";

export type { ActiveGridDrag, GridDragItem } from "../lib/gridDrag";

/** Options for {@link useGridCardDrag}. */
export interface UseGridCardDragOptions<T extends GridDragItem> {
  items: readonly T[];
  gridContainerRef: RefObject<HTMLElement | null>;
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
  const [overrideOrder, setOverrideOrder] = useState<{ baseKey: string; paths: string[] } | null>(
    null,
  );
  const sessionCleanupRef = useRef<(() => void) | null>(null);
  const clickSwallowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const onMoveToFolderRef = useRef(onMoveToFolder);
  onMoveToFolderRef.current = onMoveToFolder;
  const onMoveSelectedToFolderRef = useRef(onMoveSelectedToFolder);
  onMoveSelectedToFolderRef.current = onMoveSelectedToFolder;

  useEffect(() => {
    return () => {
      sessionCleanupRef.current?.();
      sessionCleanupRef.current = null;
      clearClickSwallow(clickSwallowTimerRef);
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

  const canReorder = allowReorder || onReorder !== undefined;

  const handleCardPointerDown = useCallback(
    (item: T, event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0 || isCardControlTarget(event.target, event.currentTarget)) return;
      if (!canReorder && !onMoveToFolderRef.current) return;

      sessionCleanupRef.current?.();
      const baseOrder = orderedPathsRef.current.slice();
      const movingPaths = selectedPaths.includes(item.path)
        ? selectedPaths.slice()
        : [item.path];
      const session = createPendingDragSession(
        item,
        event.clientX,
        event.clientY,
        event.currentTarget.getBoundingClientRect(),
        fallbackWidth,
        fallbackHeight,
        baseOrder,
        snapshotGridCards(gridContainerRef.current),
        movingPaths,
      );

      const finishSession = () => {
        sessionCleanupRef.current?.();
        sessionCleanupRef.current = null;
      };

      const onPointerMove = (moveEvent: globalThis.PointerEvent) => {
        const next = advanceDragSession(
          session,
          moveEvent,
          itemsByPathRef.current,
          canReorder,
          Boolean(onMoveToFolderRef.current),
          folderZoneAxis,
        );
        if (next) setDragState(next);
      };

      const onPointerUp = () => {
        const wasActive = session.active;
        finishSession();
        setDragState(null);
        if (!wasActive) return;

        scheduleClickSwallow(clickSwallowTimerRef);
        const outcome = resolveGridDropOutcome(session, baseOrder, canReorder);
        if (!outcome) return;
        if (outcome.kind === "move") {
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
      fallbackHeight,
      fallbackWidth,
      folderZoneAxis,
      gridContainerRef,
      itemsPropKey,
      selectedPaths,
    ],
  );

  return { orderedItems, itemsByPath, dragState, handleCardPointerDown };
}
