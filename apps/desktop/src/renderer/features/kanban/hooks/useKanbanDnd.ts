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
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { DisposableStore } from "@workspace/utils";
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
  // Window listeners for the armed gesture live here; clearing the store
  // removes them and restores `userSelect` (registered per gesture below).
  const [dragStore] = useState(() => new DisposableStore());
  // Latest pointer position for the preview, applied once React mounts the
  // overlay element (the ref is still null inside the activating move).
  const previewPosRef = useRef<{ x: number; y: number; width: number } | null>(
    null,
  );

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

  // Unmount mid-gesture: drop every window listener and unfreeze selection.
  useEffect(() => {
    return () => {
      dragStore.dispose();
      document.body.style.userSelect = "";
    };
  }, [dragStore]);

  // Position the preview overlay as soon as React mounts it, pre-paint.
  useLayoutEffect(() => {
    const preview = previewRef.current;
    const pos = previewPosRef.current;
    if (!preview || !pos) return;
    preview.style.width = `${pos.width}px`;
    preview.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
  }, [activeDrag]);

  const endDrag = useCallback(() => {
    dragStore.clear();
    pendingRef.current = null;
    snapshotRef.current = null;
    overIdRef.current = null;
    previewPosRef.current = null;
    setActiveDrag(null);
    setActiveId(null);
    setOverLaneId(null);
    setOverCardId(null);
    commitItems(buildItems(boardRef.current));
  }, [commitItems, dragStore]);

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
      // The overlay mounts on the render this state change schedules, so
      // stash the position for the layout effect instead of styling a
      // ref that is still null here.
      previewPosRef.current = {
        x: event.clientX - pending.offsetX,
        y: event.clientY - pending.offsetY,
        width: pending.sourceWidth,
      };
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
      // card (pointer past its midpoint → after it) or at the lane end.
      const below =
        overRect !== null && clientY > overRect.top + overRect.height / 2;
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
      // Interactive descendants own the gesture (rename inputs, checkboxes,
      // menu triggers, and explicit non-drag controls): arming a drag from
      // them breaks inline edits, while card/lane title buttons remain draggable.
      const eventTarget = event.target as Element | null;
      if (
        eventTarget?.closest(
          'input, textarea, select, [role="checkbox"], [aria-haspopup="menu"], [contenteditable="true"], [data-no-drag]',
        )
      ) {
        return;
      }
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
        previewPosRef.current = {
          x: moveEvent.clientX - pending.offsetX,
          y: moveEvent.clientY - pending.offsetY,
          width: pending.sourceWidth,
        };
        const preview = previewRef.current;
        if (preview) {
          preview.style.width = `${pending.sourceWidth}px`;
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
        if (wasActivated) {
          // Suppress the trailing click after a title-button drag so release
          // does not trigger inline rename.
          dragStore.addEventListener(
            window,
            "click",
            (clickEvent) => {
              clickEvent.preventDefault();
              clickEvent.stopPropagation();
            },
            { capture: true, once: true },
          );
          if (snapshot && overId) {
            commitDrop(snapshot, liveItems, activeDragId, overId, applyMutation);
          }
        }
      };
      const onCancel = () => endDrag();
      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === "Escape") endDrag();
      };

      // One store per gesture: endDrag clears it, unmount disposes it.
      dragStore.clear();
      dragStore.add(() => {
        document.body.style.userSelect = "";
      });
      dragStore.addEventListener(window, "pointermove", onMove);
      dragStore.addEventListener(window, "pointerup", onUp);
      dragStore.addEventListener(window, "pointercancel", onCancel);
      dragStore.addEventListener(window, "keydown", onKeyDown);
    },
    [activateDrag, applyMutation, dragOver, dragStore, endDrag],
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
