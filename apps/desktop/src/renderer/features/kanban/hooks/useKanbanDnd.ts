/**
 * Kanban drag-and-drop — @dnd-kit multiple-containers sorting (cards within
 * lanes, lanes within the board), the industry-standard dnd-kit setup. Two
 * sensors: PointerSensor with a 5 px activation threshold (clicks still
 * toggle/edit cards — the pointer path lets dnd-kit own the gesture instead of
 * the browser's HTML5 drag API), and KeyboardSensor for keyboard reordering.
 *
 * The board is the source of truth. A drag snapshots the layout once
 * (`buildSnapshot`), live-reorders an id-only `Items` view (`itemsRef`),
 * and the drop commits ONE mutation (`commitDrop` → `moveCard` /
 * `moveLane`) through the same `applyMutation` seam as every other edit —
 * no per-frame IPC, no re-parse, no board re-render during the drag (only
 * CSS transforms move).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type {
  CollisionDetection,
  DndContextProps,
  DragEndEvent,
  DragOverEvent,
  DragStartEvent,
  SensorDescriptor,
  SensorOptions,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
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

/** Follow the pointer, so `over` flips the instant it crosses a lane
 * boundary. Rect-corner collision (`closestCorners`) lags by half a card:
 * the source lane's huge rect stays "closest" while the dragged card still
 * overlaps it, and the target lane only registers after the card has been
 * flung past the edge. Keyboard drags carry no pointer → rect fallback. */
const kanbanCollisionDetection: CollisionDetection = (args) => {
  const pointer = pointerWithin(args);
  return pointer.length > 0 ? pointer : rectIntersection(args);
};

export interface UseKanbanDndOptions {
  board: KanbanBoard | null;
  applyMutation: (mutate: (board: KanbanBoard) => KanbanBoard) => void;
}

/** Sensors configured for the board drag (pointer + keyboard). */
type KanbanSensors = SensorDescriptor<SensorOptions>[];

export interface KanbanDnd {
  sensors: KanbanSensors;
  dndProps: Pick<
    DndContextProps,
    | "collisionDetection"
    | "onDragStart"
    | "onDragOver"
    | "onDragEnd"
    | "onDragCancel"
  >;
  /** Live layout consumed by the SortableContexts. */
  items: Items;
  /** Item under the pointer — rendered in the DragOverlay. */
  activeDrag: ActiveDrag | null;
  /** Lane currently under the pointer (derived from the over target, so
   * hovering any card in a lane highlights the whole column). */
  overLaneId: string | null;
}

export function useKanbanDnd({
  board,
  applyMutation,
}: UseKanbanDndOptions): KanbanDnd {
  const [items, setItems] = useState<Items>(() => buildItems(board));
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [activeDrag, setActiveDrag] = useState<ActiveDrag | null>(null);
  const [overLaneId, setOverLaneId] = useState<string | null>(null);
  const snapshotRef = useRef<DragSnapshot | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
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

  const handleDragStart = useCallback(
    (event: DragStartEvent) => {
      const snapshot = buildSnapshot(board);
      if (!snapshot) return;
      snapshotRef.current = snapshot;
      commitItems(buildItems(board));
      const activeId = String(event.active.id);
      if (isLaneId(activeId)) {
        const origin = snapshot.lanes.get(activeId);
        if (origin) {
          setActiveDrag({
            kind: "lane",
            lane: origin.lane,
            laneIndex: origin.laneIndex,
          });
        }
      } else {
        const origin = snapshot.cards.get(activeId);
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
    },
    [board, commitItems],
  );

  const handleDragOver = useCallback(
    (event: DragOverEvent) => {
      const { active, over } = event;
      if (!over) {
        setOverLaneId(null);
        return;
      }
      const activeId = String(active.id);
      const overId = String(over.id);
      if (activeId === overId) return;

      const prev = itemsRef.current;
      const activeLaneId = findLaneOf(prev, activeId);
      const overLaneId = findLaneOf(prev, overId);
      setOverLaneId(overLaneId);
      if (!activeLaneId || !overLaneId) return;

      // Lane reorder (over a sibling lane, or a card inside one).
      if (isLaneId(activeId)) {
        const from = prev.lanes.indexOf(activeId);
        const to = prev.lanes.indexOf(overLaneId);
        if (from === -1 || to === -1 || from === to) return;
        updateItems((it) => ({ ...it, lanes: arrayMove(it.lanes, from, to) }));
        return;
      }
      // Same-lane card reorder: swap towards the over card. (Overing the
      // lane itself — a gap between cards, or the empty body — is a no-op
      // live; the drop still commits through the final position.)
      if (activeLaneId === overLaneId) {
        const lane = prev.cards[activeLaneId];
        const from = lane.indexOf(activeId);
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
      // card (below → after it) or at the over lane's end.
      const below =
        active.rect.current.translated != null &&
        over.rect != null &&
        active.rect.current.translated.top > over.rect.top + over.rect.height;
      updateItems((it) => ({
        ...it,
        cards: {
          ...it.cards,
          [activeLaneId]: it.cards[activeLaneId].filter(
            (id) => id !== activeId,
          ),
          [overLaneId]: insertCardInto(
            it.cards[overLaneId],
            activeId,
            overId,
            below,
          ),
        },
      }));
    },
    [updateItems],
  );

  const endDrag = useCallback(() => {
    snapshotRef.current = null;
    setActiveDrag(null);
    setOverLaneId(null);
    commitItems(buildItems(board));
  }, [board, commitItems]);

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const snapshot = snapshotRef.current;
      const over = event.over;
      try {
        if (snapshot && over) {
          commitDrop(
            snapshot,
            itemsRef.current,
            String(event.active.id),
            String(over.id),
            applyMutation,
          );
        }
      } finally {
        endDrag();
      }
    },
    [applyMutation, endDrag],
  );

  const dndProps = useMemo<KanbanDnd["dndProps"]>(
    () => ({
      collisionDetection: kanbanCollisionDetection,
      onDragStart: handleDragStart,
      onDragOver: handleDragOver,
      onDragEnd: handleDragEnd,
      onDragCancel: endDrag,
    }),
    [handleDragStart, handleDragOver, handleDragEnd, endDrag],
  );

  return { sensors, dndProps, items, activeDrag, overLaneId };
}
