/**
 * Kanban drag-and-drop — pointer-based multiple-containers sorting (cards
 * within lanes, lanes within the board) with no drag library: one pointer
 * gesture with a 5 px activation threshold (clicks still toggle/edit cards),
 * hit-tested against the rendered board via `data-kanban-*` attributes.
 *
 * The board is the source of truth. A drag snapshots the layout once
 * (`buildSnapshot`), live-reorders an id-only `Items` view (`itemsRef`),
 * and the drop commits ONE mutation (`commitDrop` → `moveCard` /
 * `moveLane`) through the same `applyMutation` seam as every other edit.
 * The dragged original stays in the layout (dimmed); a fixed preview
 * element follows the pointer (positioned through a ref, so pointer moves
 * leave the board unrendered).
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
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

export interface UseKanbanDndOptions {
  board: KanbanBoard | null;
  applyMutation: (mutate: (board: KanbanBoard) => KanbanBoard) => void;
}

export interface KanbanDnd {
  /** Live layout (lanes + per-lane card ids) consumed by the board. */
  items: Items;
  /** Item under the pointer — rendered as the floating drag preview. */
  activeDrag: ActiveDrag | null;
  /** Id of the item being dragged (lane or card), or null. */
  activeId: string | null;
  /** Lane currently under the pointer (hovering any card in a lane
   *  highlights the whole column). */
  overLaneId: string | null;
  /** Card currently under the pointer, when directly over a card. */
  overCardId: string | null;
  /** Ref for the fixed drag-preview element; the hook positions it. */
  previewRef: RefObject<HTMLDivElement | null>;
  /** Pointer-down handler for card/lane activators: arms a drag for `id`. */
  onItemPointerDown: (id: string) => (event: ReactPointerEvent) => void;
}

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

export function useKanbanDnd({
  board,
  applyMutation,
}: UseKanbanDndOptions): KanbanDnd {
  const [items, setItems] = useState<Items>(() => buildItems(board));
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overLaneId, setOverLaneId] = useState<string | null>(null);
  const [overCardId, setOverCardId] = useState<string | null>(null);
  const snapshotRef = useRef<DragSnapshot | null>(null);
  const boardRef = useRef(board);
  boardRef.current = board;
  const previewRef = useRef<HTMLDivElement | null>(null);
  const pendingRef = useRef<PendingDrag | null>(null);
  const overIdRef = useRef<string | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const commitItems = useCallback((next: Items) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

  const updateItems = useCallback((updater: (prev: Items) => Items) => {
    setItems((prev) => {
      const next = updater(prev);
      itemsRef.current = next;
      return next;
    });
  }, []);

  // Rebuild the layout whenever the board changes between drags.
  useEffect(() => {
    if (snapshotRef.current) return;
    commitItems(buildItems(board));
  }, [board, commitItems]);

  const endDrag = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    pendingRef.current = null;
    snapshotRef.current = null;
    overIdRef.current = null;
    setActiveDrag(null);
    setActiveId(null);
    setOverLaneId(null);
    setOverCardId(null);
    commitItems(buildItems(boardRef.current));
  }, [commitItems]);

  const activateDrag = useCallback(
    (pending: PendingDrag, event: PointerEvent) => {
      const snapshot = buildSnapshot(boardRef.current);
      if (!snapshot) return false;
      snapshotRef.current = snapshot;
      commitItems(buildItems(boardRef.current));
      setActiveId(pending.id);
      if (isLaneId(pending.id)) {
        const origin = snapshot.lanes.get(pending.id);
        if (origin) {
          setActiveDrag({
            kind: "lane",
            lane: origin.lane,
            laneIndex: origin.laneIndex,
          });
        }
      } else {
        const origin = snapshot.cards.get(pending.id);
        if (origin) {
          const entry =
            snapshot.board.lanes[origin.laneIndex]?.entries[origin.entryIndex];
          if (entry && typeof entry !== "string") {
            setActiveDrag({
              kind: "card",
              card: entry,
              laneIndex: origin.laneIndex,
              entryIndex: origin.entryIndex,
            });
          }
        }
      }
      const preview = previewRef.current;
      if (preview) {
        preview.style.width = `${pending.sourceWidth}px`;
        preview.style.transform = `translate3d(${event.clientX - pending.offsetX}px, ${event.clientY - pending.offsetY}px, 0)`;
      }
      document.body.style.userSelect = "none";
      return true;
    },
    [commitItems],
  );

  const dragOver = useCallback(
    (activeDragId: string, clientX: number, clientY: number) => {
      const elements = document.elementsFromPoint(clientX, clientY);
      let overId: string | null = null;
      let overRect: DOMRect | null = null;
      for (const el of elements) {
        if (!(el instanceof HTMLElement)) continue;
        const cardEl = el.closest<HTMLElement>("[data-kanban-card-id]");
        if (cardEl) {
          overId = cardEl.dataset.kanbanCardId ?? null;
          overRect = cardEl.getBoundingClientRect();
          break;
        }
        const laneEl = el.closest<HTMLElement>("[data-kanban-lane-id]");
        if (laneEl) {
          overId = laneEl.dataset.kanbanLaneId ?? null;
          overRect = laneEl.getBoundingClientRect();
          break;
        }
      }
      overIdRef.current = overId;
      setOverCardId(
        overId && overId.startsWith("card-") && overId !== activeDragId
          ? overId
          : null,
      );
      if (!overId || overId === activeDragId) {
        setOverLaneId(findLaneOf(itemsRef.current, activeDragId));
        return;
      }
      const prev = itemsRef.current;
      const activeLaneId = findLaneOf(prev, activeDragId);
      const laneOfOver = findLaneOf(prev, overId);
      setOverLaneId(laneOfOver);
      if (!activeLaneId || !laneOfOver) return;

      // Lane reorder (over a sibling lane, or a card inside one).
      if (isLaneId(activeDragId)) {
        const from = prev.lanes.indexOf(activeDragId);
        const to = prev.lanes.indexOf(laneOfOver);
        if (from === -1 || to === -1 || from === to) return;
        updateItems((it) => ({ ...it, lanes: arrayMove(it.lanes, from, to) }));
        return;
      }
      // Same-lane card reorder: swap towards the over card. (Overing the
      // lane itself — a gap between cards, or the empty body — is a no-op
      // live; the drop still commits through the final position.)
      if (activeLaneId === laneOfOver) {
        const lane = prev.cards[activeLaneId];
        const from = lane.indexOf(activeDragId);
        const to = lane.indexOf(overId);
        if (from === -1 || to === -1 || from === to) return;
        updateItems((it) => ({
          ...it,
          cards: {
            ...it.cards,
            [activeLaneId]: arrayMove(it.cards[activeLaneId], from, to),
          },
        }));
        return;
      }
      // Cross-lane move: pull out of the source lane, insert at the over
      // card (pointer past its bottom edge → after it) or at the lane end.
      const below = overRect !== null && clientY > overRect.bottom;
      updateItems((it) => ({
        ...it,
        cards: {
          ...it.cards,
          [activeLaneId]: it.cards[activeLaneId].filter(
            (id) => id !== activeDragId,
          ),
          [laneOfOver]: insertCardInto(
            it.cards[laneOfOver],
            activeDragId,
            overId,
            below,
          ),
        },
      }));
    },
    [updateItems],
  );

  const onItemPointerDown = useCallback(
    (id: string) => (event: ReactPointerEvent) => {
      if (event.button !== 0 || pendingRef.current) return;
      const target = event.currentTarget as HTMLElement;
      const rect = target.getBoundingClientRect();
      const pending: PendingDrag = {
        id,
        startX: event.clientX,
        startY: event.clientY,
        offsetX: event.clientX - rect.left,
        offsetY: event.clientY - rect.top,
        sourceWidth: rect.width,
        activated: false,
      };
      pendingRef.current = pending;

      const cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKeyDown);
        document.body.style.userSelect = "";
      };
      cleanupRef.current = cleanup;

      const onMove = (moveEvent: PointerEvent) => {
        if (!pending.activated) {
          const dx = moveEvent.clientX - pending.startX;
          const dy = moveEvent.clientY - pending.startY;
          if (Math.hypot(dx, dy) < ACTIVATION_DISTANCE_PX) return;
          if (!activateDrag(pending, moveEvent)) {
            endDrag();
            return;
          }
          pending.activated = true;
        }
        const preview = previewRef.current;
        if (preview) {
          preview.style.transform = `translate3d(${moveEvent.clientX - pending.offsetX}px, ${moveEvent.clientY - pending.offsetY}px, 0)`;
        }
        dragOver(pending.id, moveEvent.clientX, moveEvent.clientY);
      };
      const onUp = () => {
        const wasActivated = pending.activated;
        const snapshot = snapshotRef.current;
        const overId = overIdRef.current;
        const activeDragId = pending.id;
        // Capture the live-reordered layout BEFORE `endDrag` rebuilds it
        // from the board: `commitDrop` reads the final positions there.
        const liveItems = itemsRef.current;
        endDrag();
        if (wasActivated && snapshot && overId) {
          commitDrop(snapshot, liveItems, activeDragId, overId, applyMutation);
        }
      };
      const onCancel = () => endDrag();
      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === "Escape") endDrag();
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKeyDown);
    },
    [activateDrag, applyMutation, dragOver, endDrag],
  );

  return {
    items,
    activeDrag,
    activeId,
    overLaneId,
    overCardId,
    previewRef,
    onItemPointerDown,
  };
}
