/**
 * Imperative kanban pointer DnD controller over the shared `@workspace/ui`
 * drag seam (`dragGeometry`, `dragOverlay`, `dragTarget`, `dragShield`).
 * Ghost and insertion pill mount on `document.body` outside leaf containment;
 * hit testing runs on frozen rects from `../lib/dndHitTest` with rAF
 * coalescing and edge auto-scroll.
 */
import { rectOf, validRect } from "@workspace/ui/lib/dragGeometry";
import { createViewportDragOverlay } from "@workspace/ui/lib/dragOverlay";
import {
  DisposableStore,
  batch,
  signal,
  type Signal,
} from "@workspace/utils/pure";
import type { KanbanBoard } from "../types";
import {
  buildItems,
  buildSnapshot,
  commitDrop,
  isLaneId,
  type ActiveDrag,
  type DragSnapshot,
  type Items,
} from "../lib/dnd";
import {
  buildFinalItemsForDrop,
  captureBoardSnapshot,
  computeKanbanDropTarget,
  type KanbanDropTarget,
  type KanbanHitSnapshot,
} from "../lib/dndHitTest";

export type { KanbanDropTarget };

const ACTIVATION_DISTANCE_PX = 5;
const AUTO_SCROLL_EDGE_PX = 40;
const AUTO_SCROLL_STEP_PX = 12;
const INTERACTIVE_DRAG_GUARD =
  'input, textarea, select, [role="checkbox"], [aria-haspopup="menu"], [contenteditable="true"], [data-no-drag]';

interface PendingDrag {
  id: string;
  pointerId: number;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  sourceWidth: number;
  sourceEl: HTMLElement;
  activated: boolean;
}

export interface KanbanDndOptions {
  readonly board: KanbanBoard | null;
  readonly applyMutation: (mutate: (board: KanbanBoard) => KanbanBoard) => void;
  readonly renderGhost?: (drag: ActiveDrag) => HTMLElement;
  readonly overlayHost?: HTMLElement;
}

export interface KanbanDndController {
  readonly items: Signal<Items>;
  readonly activeDrag: Signal<ActiveDrag | null>;
  readonly activeId: Signal<string | null>;
  readonly overLaneId: Signal<string | null>;
  readonly overCardId: Signal<string | null>;
  readonly dropTarget: Signal<KanbanDropTarget | null>;
  setBoardElement(element: HTMLElement | null): void;
  setGhostRenderer(renderer: ((drag: ActiveDrag) => HTMLElement) | null): void;
  onItemPointerDown(id: string): (event: PointerEvent) => void;
  updateBoard(board: KanbanBoard | null): void;
  destroy(): void;
}

function defaultGhost(drag: ActiveDrag): HTMLElement {
  const el = document.createElement("div");
  el.textContent = drag.kind === "card" ? drag.card.title_raw : drag.lane.title;
  return el;
}

export function createKanbanDnd(
  options: KanbanDndOptions,
): KanbanDndController {
  const overlay = createViewportDragOverlay({ host: options.overlayHost });
  const items = signal<Items>(buildItems(options.board));
  const activeDrag = signal<ActiveDrag | null>(null);
  const activeId = signal<string | null>(null);
  const overLaneId = signal<string | null>(null);
  const overCardId = signal<string | null>(null);
  const dropTarget = signal<KanbanDropTarget | null>(null);

  const dragStore = new DisposableStore();
  let board: KanbanBoard | null = options.board;
  let boardEl: HTMLElement | null = null;
  let renderGhost: (drag: ActiveDrag) => HTMLElement =
    options.renderGhost ?? defaultGhost;
  let pending: PendingDrag | null = null;
  let snapshot: DragSnapshot | null = null;
  let hitSnapshot: KanbanHitSnapshot | null = null;
  let snapshotStale = false;
  let currentTarget: KanbanDropTarget | null = null;
  let frame = 0;
  let framePending = false;
  let autoScrollFrame = 0;
  let latestMove: { x: number; y: number } | null = null;
  let suppressTimer: ReturnType<typeof setTimeout> | null = null;
  let clickCapture: ((event: Event) => void) | null = null;
  let destroyed = false;

  const clearClickSuppression = () => {
    if (suppressTimer !== null) {
      clearTimeout(suppressTimer);
      suppressTimer = null;
    }
    if (clickCapture) {
      window.removeEventListener("click", clickCapture, true);
      clickCapture = null;
    }
  };

  const armClickSuppression = () => {
    clearClickSuppression();
    const swallow = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      clearClickSuppression();
    };
    clickCapture = swallow;
    window.addEventListener("click", swallow, true);
    suppressTimer = setTimeout(clearClickSuppression, 0);
  };

  const cancelFrames = () => {
    if (framePending && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(frame);
    }
    framePending = false;
    frame = 0;
    if (autoScrollFrame && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(autoScrollFrame);
    }
    autoScrollFrame = 0;
    latestMove = null;
  };

  const ensureHitSnapshot = (): KanbanHitSnapshot => {
    if (!hitSnapshot || snapshotStale) {
      hitSnapshot = captureBoardSnapshot(boardEl);
      snapshotStale = false;
    }
    return hitSnapshot;
  };

  const updateTargetAt = (x: number, y: number) => {
    if (!pending) return;
    const next = computeKanbanDropTarget(
      ensureHitSnapshot(),
      pending.id,
      x,
      y,
      currentTarget,
    );
    currentTarget = next;
    overlay.setIndicator(next ? next.indicatorRect : null, "vertical");
    batch(() => {
      dropTarget.set(next);
      overLaneId.set(next?.laneId ?? null);
      overCardId.set(null);
    });
  };

  const processLatestMove = () => {
    const move = latestMove;
    if (!move || !pending || !pending.activated || destroyed) return;
    overlay.moveGhost(move.x - pending.offsetX, move.y - pending.offsetY);
    updateTargetAt(move.x, move.y);
  };

  const scheduleMove = (x: number, y: number) => {
    latestMove = { x, y };
    if (framePending) return;
    if (typeof requestAnimationFrame !== "function") {
      processLatestMove();
      return;
    }
    framePending = true;
    frame = requestAnimationFrame(() => {
      framePending = false;
      frame = 0;
      processLatestMove();
    });
  };

  const autoScrollTick = () => {
    if (!pending || !pending.activated || !latestMove || destroyed) return;
    let scrolled = false;
    if (boardEl) {
      const bRect = rectOf(boardEl);
      if (validRect(bRect)) {
        if (latestMove.x < bRect.x + AUTO_SCROLL_EDGE_PX) {
          const prev = boardEl.scrollLeft;
          boardEl.scrollLeft -= AUTO_SCROLL_STEP_PX;
          if (boardEl.scrollLeft !== prev) scrolled = true;
        } else if (
          latestMove.x > bRect.x + bRect.width - AUTO_SCROLL_EDGE_PX
        ) {
          const prev = boardEl.scrollLeft;
          boardEl.scrollLeft += AUTO_SCROLL_STEP_PX;
          if (boardEl.scrollLeft !== prev) scrolled = true;
        }
      }
    }
    if (currentTarget?.kind === "card" && hitSnapshot) {
      const lane = hitSnapshot.lanes.find(
        (entry) => entry.id === currentTarget?.laneId,
      );
      const bodyEl = lane?.bodyEl;
      if (bodyEl && lane && validRect(lane.bodyRect)) {
        if (latestMove.y < lane.bodyRect.y + AUTO_SCROLL_EDGE_PX) {
          const prev = bodyEl.scrollTop;
          bodyEl.scrollTop -= AUTO_SCROLL_STEP_PX;
          if (bodyEl.scrollTop !== prev) scrolled = true;
        } else if (
          latestMove.y >
          lane.bodyRect.y + lane.bodyRect.height - AUTO_SCROLL_EDGE_PX
        ) {
          const prev = bodyEl.scrollTop;
          bodyEl.scrollTop += AUTO_SCROLL_STEP_PX;
          if (bodyEl.scrollTop !== prev) scrolled = true;
        }
      }
    }
    if (scrolled) {
      snapshotStale = true;
      updateTargetAt(latestMove.x, latestMove.y);
    }
    autoScrollFrame = requestAnimationFrame(autoScrollTick);
  };

  const endDrag = () => {
    cancelFrames();
    dragStore.clear();
    overlay.clear();
    pending = null;
    snapshot = null;
    hitSnapshot = null;
    snapshotStale = false;
    currentTarget = null;
    batch(() => {
      activeDrag.set(null);
      activeId.set(null);
      overLaneId.set(null);
      overCardId.set(null);
      dropTarget.set(null);
    });
    items.set(buildItems(board));
  };

  const pointerMatches = (gesture: PendingDrag, event: PointerEvent): boolean => {
    if (typeof event.pointerId !== "number") return true;
    if (gesture.pointerId === 0 || event.pointerId === 0) return true;
    return event.pointerId === gesture.pointerId;
  };

  const activateDrag = (gesture: PendingDrag, event: PointerEvent): boolean => {
    const nextSnapshot = buildSnapshot(board);
    if (!nextSnapshot) return false;
    let drag: ActiveDrag | null = null;
    if (isLaneId(gesture.id)) {
      const origin = nextSnapshot.lanes.get(gesture.id);
      if (origin) {
        drag = { kind: "lane", lane: origin.lane, laneIndex: origin.laneIndex };
      }
    } else {
      const origin = nextSnapshot.cards.get(gesture.id);
      if (origin) {
        const entry =
          nextSnapshot.board.lanes[origin.laneIndex]?.entries[
            origin.entryIndex
          ];
        if (entry && typeof entry !== "string") {
          drag = {
            kind: "card",
            card: entry,
            laneIndex: origin.laneIndex,
            entryIndex: origin.entryIndex,
          };
        }
      }
    }
    if (!drag) return false;
    snapshot = nextSnapshot;
    items.set(buildItems(board));
    hitSnapshot = captureBoardSnapshot(boardEl);
    snapshotStale = false;
    batch(() => {
      activeId.set(gesture.id);
      activeDrag.set(drag);
    });
    overlay.showGhost(
      renderGhost(drag),
      event.clientX - gesture.offsetX,
      event.clientY - gesture.offsetY,
      gesture.sourceWidth,
    );
    const invalidate = () => {
      snapshotStale = true;
    };
    dragStore.addEventListener(window, "scroll", invalidate, { capture: true });
    dragStore.addEventListener(window, "resize", invalidate);
    try {
      gesture.sourceEl.setPointerCapture?.(gesture.pointerId);
    } catch {
      // Pointer capture is best-effort in jsdom / edge cases.
    }
    if (typeof requestAnimationFrame === "function") {
      autoScrollFrame = requestAnimationFrame(autoScrollTick);
    }
    return true;
  };

  const onItemPointerDown = (id: string) => (event: PointerEvent) => {
    if (destroyed || event.button !== 0 || pending) return;
    const eventTarget = event.target as Element | null;
    if (eventTarget?.closest(INTERACTIVE_DRAG_GUARD)) return;
    const target = event.currentTarget as HTMLElement | null;
    if (!target) return;
    const rect = rectOf(target);
    const gesture: PendingDrag = {
      id,
      pointerId: typeof event.pointerId === "number" ? event.pointerId : 1,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.x,
      offsetY: event.clientY - rect.y,
      sourceWidth: rect.width,
      sourceEl: target,
      activated: false,
    };
    pending = gesture;

    const onMove = (moveEvent: PointerEvent) => {
      if (destroyed || !pointerMatches(gesture, moveEvent)) return;
      if (!gesture.activated) {
        const dx = moveEvent.clientX - gesture.startX;
        const dy = moveEvent.clientY - gesture.startY;
        if (Math.hypot(dx, dy) < ACTIVATION_DISTANCE_PX) return;
        if (!activateDrag(gesture, moveEvent)) {
          endDrag();
          return;
        }
        gesture.activated = true;
        latestMove = { x: moveEvent.clientX, y: moveEvent.clientY };
        updateTargetAt(moveEvent.clientX, moveEvent.clientY);
        return;
      }
      moveEvent.preventDefault?.();
      scheduleMove(moveEvent.clientX, moveEvent.clientY);
    };

    const onUp = (upEvent: PointerEvent) => {
      if (destroyed || !pointerMatches(gesture, upEvent)) return;
      const wasActivated = gesture.activated;
      const dropSnapshot = snapshot;
      const liveItems = items.get();
      const dragId = gesture.id;
      let finalTarget = currentTarget;
      if (wasActivated) {
        cancelFrames();
        finalTarget = computeKanbanDropTarget(
          ensureHitSnapshot(),
          dragId,
          upEvent.clientX,
          upEvent.clientY,
          currentTarget,
        );
      }
      endDrag();
      if (!wasActivated) return;
      armClickSuppression();
      if (dropSnapshot && finalTarget) {
        const resolved = buildFinalItemsForDrop(liveItems, dragId, finalTarget);
        if (resolved) {
          commitDrop(
            dropSnapshot,
            resolved.items,
            dragId,
            resolved.overId,
            (mutate) => {
              options.applyMutation(mutate);
            },
          );
        }
      }
    };

    const onCancel = () => endDrag();
    const onBlur = () => endDrag();
    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape") {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        endDrag();
      }
    };

    dragStore.clear();
    dragStore.addEventListener(window, "pointermove", onMove);
    dragStore.addEventListener(window, "pointerup", onUp);
    dragStore.addEventListener(window, "pointercancel", onCancel);
    dragStore.addEventListener(window, "blur", onBlur);
    dragStore.addEventListener(window, "keydown", onKeyDown, { capture: true });
  };

  return {
    items,
    activeDrag,
    activeId,
    overLaneId,
    overCardId,
    dropTarget,
    setBoardElement(element) {
      boardEl = element;
    },
    setGhostRenderer(renderer) {
      renderGhost = renderer ?? defaultGhost;
    },
    onItemPointerDown,
    updateBoard(nextBoard) {
      if (destroyed) return;
      board = nextBoard;
      if (snapshot) return;
      items.set(buildItems(nextBoard));
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      endDrag();
      clearClickSuppression();
      dragStore.dispose();
      overlay.destroy();
      boardEl = null;
    },
  };
}
