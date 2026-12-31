import { signal, type ReadonlySignal } from "@workspace/utils/pure";
import { prefersReducedMotion } from "./prefersReducedMotion";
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
} from "./gridDrag";
import { pathForRowKey, rowKey } from "./rowIdentity";

const SETTLE_FALLBACK_MS = 240;

export interface GridCardDragOptions<T extends GridDragItem> {
  getItems: () => readonly T[];
  getSelectedPaths: () => readonly string[];
  getGridContainer: () => HTMLElement | null;
  getScrollContainer?: () => HTMLElement | null;
  getVirtualLayout?: () => VirtualGridLayout | undefined;
  getFallbackWidth: () => number;
  getFallbackHeight: () => number;
  getAllowReorder: () => boolean;
  getOnReorder: () => ((orderedPaths: string[]) => void) | undefined;
  getOnMoveToFolder: () =>
    | ((sourcePath: string, targetFolderPath: string) => void)
    | undefined;
  getOnMoveSelectedToFolder?: () =>
    | ((sourcePaths: string[], targetFolderPath: string) => void)
    | undefined;
  folderZoneAxis?: FolderDropZoneAxis;
}

export interface GridCardDragController<T extends GridDragItem> {
  readonly dragState: ReadonlySignal<ActiveGridDrag | null>;
  readonly settlingDrag: ReadonlySignal<SettlingGridDrag | null>;
  readonly overrideOrder: ReadonlySignal<{ baseKey: string; paths: string[] } | null>;
  orderItems(items: readonly T[]): T[];
  handleCardPointerDown(item: T, event: PointerEvent): void;
  clearSettlingDrag(): void;
  destroy(): void;
}

function itemsKey(items: readonly { path: string }[]): string {
  return items.map((item) => item.path).join("\u0000");
}

/** Native view-owned drag-to-reorder / magnetic folder-drop controller. */
export function createGridCardDrag<T extends GridDragItem>(
  options: GridCardDragOptions<T>,
): GridCardDragController<T> {
  const dragState = signal<ActiveGridDrag | null>(null);
  const settlingDrag = signal<SettlingGridDrag | null>(null);
  const overrideOrder = signal<{ baseKey: string; paths: string[] } | null>(
    null,
  );
  let sessionCleanup: (() => void) | null = null;
  let autoScrollStop: (() => void) | null = null;
  const clickSwallowTimerRef: { current: ReturnType<typeof setTimeout> | null } =
    { current: null };
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let settleRaf: number | null = null;
  let sessionSeq = 0;
  let destroyed = false;

  const cancelSettleAnimation = () => {
    if (settleRaf !== null) {
      cancelAnimationFrame(settleRaf);
      settleRaf = null;
    }
    if (settleTimer !== null) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
  };

  const clearSettlingDrag = () => {
    cancelSettleAnimation();
    settlingDrag.set(null);
  };

  const orderItems = (items: readonly T[]): T[] => {
    const key = itemsKey(items);
    const override = overrideOrder.get();
    const effectiveCommitted =
      options.getAllowReorder() &&
      override !== null &&
      override.baseKey === key
        ? override.paths
        : null;
    const activeOrder = dragState.get()?.liveOrder ?? effectiveCommitted;
    if (!activeOrder) return [...items];
    return orderItemsByPaths(
      items,
      activeOrder,
      new Map(items.map((item) => [item.path, item])),
    );
  };

  const handleCardPointerDown = (item: T, event: PointerEvent) => {
    if (destroyed) return;
    if (event.button !== 0) return;
    const currentTarget = event.currentTarget;
    if (
      !(currentTarget instanceof HTMLElement) ||
      isCardControlTarget(event.target, currentTarget)
    ) {
      return;
    }
    if (item.row_id && item.row_id !== item.path) return;
    const canReorder =
      options.getAllowReorder() || options.getOnReorder() !== undefined;
    const onMoveToFolder = options.getOnMoveToFolder();
    const onMoveSelectedToFolder =
      options.getOnMoveSelectedToFolder?.();
    if (!canReorder && !onMoveToFolder) return;

    sessionCleanup?.();
    clearSettlingDrag();
    const items = options.getItems();
    const baseOrder = orderItems(items).map((entry) => entry.path);
    const itemsByPathForStart = new Map(
      items.map((entry) => [entry.path, entry]),
    );
    const selectedPaths = options.getSelectedPaths();
    const movingPaths = selectedPaths.includes(rowKey(item))
      ? selectedPaths.map((key) => pathForRowKey(items, key))
      : [item.path];
    const initialVirtualLayout = options.getVirtualLayout?.();
    const session = createPendingDragSession(
      item,
      event.clientX,
      event.clientY,
      currentTarget.getBoundingClientRect(),
      options.getFallbackWidth(),
      options.getFallbackHeight(),
      baseOrder,
      initialVirtualLayout ? [] : snapshotGridCards(options.getGridContainer()),
      movingPaths,
      ++sessionSeq,
    );
    const startItemsKey = itemsKey(items);
    const allowReorder = options.getAllowReorder();

    let autoScrollRaf: number | null = null;
    let lastPointer = { clientX: event.clientX, clientY: event.clientY };
    let lastActiveDrag: ActiveGridDrag | null = null;

    const stopAutoScroll = () => {
      if (autoScrollRaf !== null) {
        cancelAnimationFrame(autoScrollRaf);
        autoScrollRaf = null;
      }
    };
    autoScrollStop?.();
    autoScrollStop = stopAutoScroll;

    const currentItemsByPath = () =>
      new Map(options.getItems().map((entry) => [entry.path, entry]));

    const stepAutoScroll = () => {
      autoScrollRaf = null;
      const scrollEl = options.getScrollContainer?.();
      if (!scrollEl || !session.active || destroyed) return;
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
          currentItemsByPath(),
          canReorder,
          Boolean(options.getOnMoveToFolder()),
          options.folderZoneAxis ?? "both",
          options.getVirtualLayout?.(),
        );
        if (next) {
          lastActiveDrag = next;
          dragState.set(next);
        }
      }
      autoScrollRaf = requestAnimationFrame(stepAutoScroll);
    };

    const finishSession = () => {
      stopAutoScroll();
      autoScrollStop = null;
      sessionCleanup?.();
      sessionCleanup = null;
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      lastPointer = { clientX: moveEvent.clientX, clientY: moveEvent.clientY };
      const next = advanceDragSession(
        session,
        moveEvent,
        currentItemsByPath(),
        canReorder,
        Boolean(options.getOnMoveToFolder()),
        options.folderZoneAxis ?? "both",
        options.getVirtualLayout?.(),
      );
      if (!next) return;
      lastActiveDrag = next;
      dragState.set(next);
      const scrollEl = options.getScrollContainer?.();
      if (scrollEl && autoScrollRaf === null) {
        const rect = scrollEl.getBoundingClientRect();
        if (
          computeEdgeScrollVelocity(
            moveEvent.clientY,
            rect.top,
            rect.bottom,
          ) !== 0
        ) {
          autoScrollRaf = requestAnimationFrame(stepAutoScroll);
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
        const container = options.getGridContainer();
        if (container) {
          const cells = container.querySelectorAll<HTMLElement>(
            "[data-grid-card-key]",
          );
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
      settlingDrag.set({
        sessionId: settledSession.sessionId,
        sourcePath: settledSession.sourcePath,
        isFolder: settledSession.isFolder,
        movingCount: settledSession.movingCount,
        fromX,
        fromY,
        grabX: settledSession.grabX,
        grabY: settledSession.grabY,
        targetRect: initialRect,
      });
      settleRaf = requestAnimationFrame(() => {
        settleRaf = null;
        if (destroyed) return;
        const updatedRect = readTargetRect();
        if (
          updatedRect.left !== initialRect.left ||
          updatedRect.top !== initialRect.top ||
          updatedRect.width !== initialRect.width ||
          updatedRect.height !== initialRect.height
        ) {
          const prev = settlingDrag.peek();
          if (prev && prev.sourcePath === settledSession.sourcePath) {
            settlingDrag.set({ ...prev, targetRect: updatedRect });
          }
        }
      });
      settleTimer = setTimeout(() => {
        settleTimer = null;
        settlingDrag.set(null);
      }, SETTLE_FALLBACK_MS);
    };

    const onPointerUp = () => {
      const wasActive = session.active;
      finishSession();
      if (!wasActive) {
        dragState.set(null);
        return;
      }
      scheduleClickSwallow(clickSwallowTimerRef);
      const outcome = resolveGridDropOutcome(session, baseOrder, canReorder);
      if (!outcome) {
        dragState.set(null);
        return;
      }
      if (outcome.kind === "move") {
        beginFolderSettle(session, outcome.targetFolderPath);
        dragState.set(null);
        if (outcome.paths.length > 1 && onMoveSelectedToFolder) {
          onMoveSelectedToFolder(outcome.paths, outcome.targetFolderPath);
        } else {
          onMoveToFolder?.(session.sourcePath, outcome.targetFolderPath);
        }
        return;
      }
      if (allowReorder) {
        overrideOrder.set({
          baseKey: startItemsKey,
          paths: outcome.nextOrder,
        });
      }
      options.getOnReorder()?.(outcome.nextOrder);
      dragState.set(null);
    };

    const onCancel = () => {
      finishSession();
      dragState.set(null);
    };
    sessionCleanup = attachGridDragListeners(
      session,
      onPointerMove,
      onPointerUp,
      onCancel,
    );
    void itemsByPathForStart;
  };

  return {
    dragState: dragState as ReadonlySignal<ActiveGridDrag | null>,
    settlingDrag: settlingDrag as ReadonlySignal<SettlingGridDrag | null>,
    overrideOrder: overrideOrder as ReadonlySignal<{
      baseKey: string;
      paths: string[];
    } | null>,
    orderItems,
    handleCardPointerDown,
    clearSettlingDrag,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      sessionCleanup?.();
      sessionCleanup = null;
      autoScrollStop?.();
      autoScrollStop = null;
      clearClickSwallow(clickSwallowTimerRef);
      cancelSettleAnimation();
    },
  };
}
