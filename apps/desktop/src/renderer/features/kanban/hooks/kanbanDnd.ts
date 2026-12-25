/**
 * Imperative kanban pointer DnD (ports the former `useKanbanDnd` controller):
 * one gesture with a 5 px activation threshold, live id reordering and one
 * commit through the board mutation seam. The dragged original stays in the
 * layout while a fixed preview element follows the pointer.
 */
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
  findLaneOf,
  insertCardInto,
  isLaneId,
  type ActiveDrag,
  type DragSnapshot,
  type Items,
} from "../lib/dnd";

const ACTIVATION_DISTANCE_PX = 5;
const INTERACTIVE_DRAG_GUARD =
  'input, textarea, select, [role="checkbox"], [aria-haspopup="menu"], [contenteditable="true"], [data-no-drag]';

function arrayMove<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

interface PendingDrag {
  id: string;
  startX: number;
  startY: number;
  offsetX: number;
  offsetY: number;
  sourceWidth: number;
  activated: boolean;
}

export interface KanbanDndOptions {
  readonly board: KanbanBoard | null;
  readonly applyMutation: (mutate: (board: KanbanBoard) => KanbanBoard) => void;
}

export interface KanbanDndController {
  readonly items: Signal<Items>;
  readonly activeDrag: Signal<ActiveDrag | null>;
  readonly activeId: Signal<string | null>;
  readonly overLaneId: Signal<string | null>;
  readonly overCardId: Signal<string | null>;
  setPreviewElement(element: HTMLElement | null): void;
  onItemPointerDown(id: string): (event: PointerEvent) => void;
  updateBoard(board: KanbanBoard | null): void;
  destroy(): void;
}

export function createKanbanDnd(
  options: KanbanDndOptions,
): KanbanDndController {
  const items = signal<Items>(buildItems(options.board));
  const activeDrag = signal<ActiveDrag | null>(null);
  const activeId = signal<string | null>(null);
  const overLaneId = signal<string | null>(null);
  const overCardId = signal<string | null>(null);

  const dragStore = new DisposableStore();
  let board: KanbanBoard | null = options.board;
  let previewEl: HTMLElement | null = null;
  let previewPos: { x: number; y: number; width: number } | null = null;
  let pending: PendingDrag | null = null;
  let snapshot: DragSnapshot | null = null;
  let overId: string | null = null;
  let destroyed = false;

  const applyPreviewStyle = () => {
    if (!previewEl || !previewPos) return;
    previewEl.style.width = `${previewPos.width}px`;
    previewEl.style.transform = `translate3d(${previewPos.x}px, ${previewPos.y}px, 0)`;
  };

  const commitItems = (next: Items) => {
    items.set(next);
  };

  const updateItems = (updater: (prev: Items) => Items) => {
    items.set(updater(items.get()));
  };

  const endDrag = () => {
    dragStore.clear();
    pending = null;
    snapshot = null;
    overId = null;
    previewPos = null;
    batch(() => {
      activeDrag.set(null);
      activeId.set(null);
      overLaneId.set(null);
      overCardId.set(null);
    });
    commitItems(buildItems(board));
    document.body.style.userSelect = "";
  };

  const activateDrag = (gesture: PendingDrag, event: PointerEvent) => {
    const nextSnapshot = buildSnapshot(board);
    if (!nextSnapshot) return false;
    snapshot = nextSnapshot;
    commitItems(buildItems(board));
    batch(() => {
      activeId.set(gesture.id);
      if (isLaneId(gesture.id)) {
        const origin = nextSnapshot.lanes.get(gesture.id);
        if (origin) {
          activeDrag.set({
            kind: "lane",
            lane: origin.lane,
            laneIndex: origin.laneIndex,
          });
        }
      } else {
        const origin = nextSnapshot.cards.get(gesture.id);
        if (origin) {
          const entry =
            nextSnapshot.board.lanes[origin.laneIndex]?.entries[
              origin.entryIndex
            ];
          if (entry && typeof entry !== "string") {
            activeDrag.set({
              kind: "card",
              card: entry,
              laneIndex: origin.laneIndex,
              entryIndex: origin.entryIndex,
            });
          }
        }
      }
    });
    previewPos = {
      x: event.clientX - gesture.offsetX,
      y: event.clientY - gesture.offsetY,
      width: gesture.sourceWidth,
    };
    applyPreviewStyle();
    document.body.style.userSelect = "none";
    return true;
  };

  const dragOver = (
    activeDragId: string,
    clientX: number,
    clientY: number,
  ) => {
    if (typeof document.elementsFromPoint !== "function") return;
    const elements = document.elementsFromPoint(clientX, clientY);
    let hitId: string | null = null;
    let overRect: DOMRect | null = null;
    for (const el of elements) {
      if (!(el instanceof HTMLElement)) continue;
      const cardEl = el.closest<HTMLElement>("[data-kanban-card-id]");
      if (cardEl) {
        hitId = cardEl.dataset.kanbanCardId ?? null;
        overRect = cardEl.getBoundingClientRect();
        break;
      }
      const laneEl = el.closest<HTMLElement>("[data-kanban-lane-id]");
      if (laneEl) {
        hitId = laneEl.dataset.kanbanLaneId ?? null;
        overRect = laneEl.getBoundingClientRect();
        break;
      }
    }
    overId = hitId;
    const prev = items.get();
    const activeLaneId = findLaneOf(prev, activeDragId);
    const nextOverCard =
      hitId && hitId.startsWith("card-") && hitId !== activeDragId
        ? hitId
        : null;
    overCardId.set(nextOverCard);
    if (!hitId || hitId === activeDragId) {
      overLaneId.set(activeLaneId);
      return;
    }
    const laneOfOver = findLaneOf(prev, hitId);
    overLaneId.set(laneOfOver);
    if (!activeLaneId || !laneOfOver) return;

    if (isLaneId(activeDragId)) {
      const from = prev.lanes.indexOf(activeDragId);
      const to = prev.lanes.indexOf(laneOfOver);
      if (from === -1 || to === -1 || from === to) return;
      updateItems((it) => ({ ...it, lanes: arrayMove(it.lanes, from, to) }));
      return;
    }
    if (activeLaneId === laneOfOver) {
      const lane = prev.cards[activeLaneId] ?? [];
      const from = lane.indexOf(activeDragId);
      const to = lane.indexOf(hitId);
      if (from === -1 || to === -1 || from === to) return;
      updateItems((it) => ({
        ...it,
        cards: {
          ...it.cards,
          [activeLaneId]: arrayMove(it.cards[activeLaneId] ?? [], from, to),
        },
      }));
      return;
    }
    const below =
      overRect !== null && clientY > overRect.top + overRect.height / 2;
    updateItems((it) => ({
      ...it,
      cards: {
        ...it.cards,
        [activeLaneId]: (it.cards[activeLaneId] ?? []).filter(
          (id) => id !== activeDragId,
        ),
        [laneOfOver]: insertCardInto(
          it.cards[laneOfOver] ?? [],
          activeDragId,
          hitId,
          below,
        ),
      },
    }));
  };

  const onItemPointerDown = (id: string) => (event: PointerEvent) => {
    if (destroyed) return;
    if (event.button !== 0 || pending) return;
    const eventTarget = event.target as Element | null;
    if (eventTarget?.closest(INTERACTIVE_DRAG_GUARD)) return;
    const target = event.currentTarget as HTMLElement | null;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const gesture: PendingDrag = {
      id,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      sourceWidth: rect.width,
      activated: false,
    };
    pending = gesture;

    const onMove = (moveEvent: PointerEvent) => {
      if (destroyed) return;
      if (!gesture.activated) {
        const dx = moveEvent.clientX - gesture.startX;
        const dy = moveEvent.clientY - gesture.startY;
        if (Math.hypot(dx, dy) < ACTIVATION_DISTANCE_PX) return;
        if (!activateDrag(gesture, moveEvent)) {
          endDrag();
          return;
        }
        gesture.activated = true;
      }
      previewPos = {
        x: moveEvent.clientX - gesture.offsetX,
        y: moveEvent.clientY - gesture.offsetY,
        width: gesture.sourceWidth,
      };
      applyPreviewStyle();
      dragOver(gesture.id, moveEvent.clientX, moveEvent.clientY);
    };
    const onUp = () => {
      if (destroyed) return;
      const wasActivated = gesture.activated;
      const dropSnapshot = snapshot;
      const dropOverId = overId;
      const liveItems = items.get();
      const dragId = gesture.id;
      endDrag();
      if (!wasActivated) return;
      dragStore.addEventListener(
        window,
        "click",
        (clickEvent) => {
          clickEvent.preventDefault();
          clickEvent.stopPropagation();
        },
        { capture: true, once: true },
      );
      if (dropSnapshot && dropOverId) {
        commitDrop(dropSnapshot, liveItems, dragId, dropOverId, (mutate) => {
          options.applyMutation(mutate);
        });
      }
    };
    const onCancel = () => endDrag();
    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape") endDrag();
    };

    dragStore.clear();
    dragStore.add(() => {
      document.body.style.userSelect = "";
    });
    dragStore.addEventListener(window, "pointermove", onMove);
    dragStore.addEventListener(window, "pointerup", onUp);
    dragStore.addEventListener(window, "pointercancel", onCancel);
    dragStore.addEventListener(window, "keydown", onKeyDown);
  };

  return {
    items,
    activeDrag,
    activeId,
    overLaneId,
    overCardId,
    setPreviewElement(element) {
      previewEl = element;
      applyPreviewStyle();
    },
    onItemPointerDown,
    updateBoard(nextBoard) {
      if (destroyed) return;
      board = nextBoard;
      if (snapshot) return;
      commitItems(buildItems(nextBoard));
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      endDrag();
      dragStore.dispose();
      previewEl = null;
      document.body.style.userSelect = "";
    },
  };
}
