/**
 * Kanban DnD — id scheme + pure layout helpers for the pointer-based
 * multiple-containers drag (`hooks/useKanbanDnd`). The gesture arrives on
 * pointer events; the browser's HTML5 drag-and-drop API is not involved,
 * which is what lets clicks, keyboard and drag share one state machine.
 *
 * Only cards are sortable; raw separator lines are inert and keep their
 * byte position (the mutation layer in `lib/board.ts` is DnD-agnostic and
 * addresses cards by ENTRY index). Ids are cheap and stable within a drag
 * snapshot: lane ids encode the board lane index, card ids prefer the
 * plugin block id with a positional fallback.
 */

import type { Card, KanbanBoard, Lane, LaneEntry } from "../types";
import { insertionEntryIndex, moveCard, moveLane } from "./board";

const LANE_PREFIX = "lane-";

/** Lane id for a board lane index — the id ENCODES the index (`lane-2`). */
const laneId = (laneIndex: number): string => `${LANE_PREFIX}${laneIndex}`;

/** Board lane index encoded in a lane id. */
export function laneIndexFromId(id: string): number {
  return Number(id.slice(LANE_PREFIX.length));
}

export const isLaneId = (id: string): boolean => id.startsWith(LANE_PREFIX);

/** Stable card id: plugin block id, else a positional fallback. */
export function cardId(
  card: Card,
  laneIndex: number,
  entryIndex: number,
): string {
  return card.block_id
    ? `card-${card.block_id}`
    : `card-${laneIndex}-${entryIndex}`;
}

/** Live drag layout: lane ids in visual order, card ids per lane. */
export interface Items {
  lanes: string[];
  cards: Record<string, string[]>;
}

/** What the DragOverlay renders while a drag is active. */
export type ActiveDrag =
  | { kind: "card"; card: Card; laneIndex: number; entryIndex: number }
  | { kind: "lane"; lane: Lane; laneIndex: number };

/** Origin of a card at drag start (needed to commit the drop). */
interface CardOrigin {
  laneIndex: number;
  entryIndex: number;
  cardOrder: number;
}

/** Origin of a lane at drag start (for lane reorder commits). */
interface LaneOrigin {
  laneIndex: number;
  lane: Lane;
}

/** Everything captured when a drag starts, so the drop commits against a
 * frozen board (the live board never changes mid-drag). */
export interface DragSnapshot {
  board: KanbanBoard;
  cards: Map<string, CardOrigin>;
  lanes: Map<string, LaneOrigin>;
}

/** Build the layout from a board. */
export function buildItems(board: KanbanBoard | null): Items {
  if (!board) return { lanes: [], cards: {} };
  const cards: Record<string, string[]> = {};
  board.lanes.forEach((lane, li) => {
    cards[laneId(li)] = lane.entries.flatMap((entry, ei) =>
      typeof entry === "string" ? [] : [cardId(entry, li, ei)],
    );
  });
  return { lanes: board.lanes.map((_, li) => laneId(li)), cards };
}

/** Capture origin positions + board for commit-at-drop. */
export function buildSnapshot(board: KanbanBoard | null): DragSnapshot | null {
  if (!board) return null;
  const cards = new Map<string, CardOrigin>();
  const lanes = new Map<string, LaneOrigin>();
  board.lanes.forEach((lane, li) => {
    lanes.set(laneId(li), { laneIndex: li, lane });
    let cardOrder = 0;
    lane.entries.forEach((entry, ei) => {
      if (typeof entry === "string") return;
      cards.set(cardId(entry, li, ei), {
        laneIndex: li,
        entryIndex: ei,
        cardOrder,
      });
      cardOrder += 1;
    });
  });
  return { board, cards, lanes };
}

/** One card resolved from the board model, with its origin position. */
export interface ResolvedLaneCard {
  cid: string;
  entry: Card;
  entryIndex: number;
  laneIndex: number;
}

/**
 * Resolve live card ids (in drag order) against the whole board. A card
 * dragged across lanes appears in the target lane's `cardIds` while its
 * entry still lives in the origin lane, so resolving against one lane's
 * entries alone drops it from the board mid-drag.
 */
export function resolveLaneCards(
  board: KanbanBoard,
  cardIds: readonly string[],
): ResolvedLaneCard[] {
  const byId = new Map<string, ResolvedLaneCard>();
  board.lanes.forEach((lane, laneIndex) => {
    lane.entries.forEach((entry, entryIndex) => {
      if (typeof entry === "string") return;
      const cid = cardId(entry, laneIndex, entryIndex);
      byId.set(cid, { cid, entry, entryIndex, laneIndex });
    });
  });
  return cardIds.flatMap((cid) => {
    const found = byId.get(cid);
    return found ? [found] : [];
  });
}

/** The lane a droppable id (lane or card) currently belongs to. */
export function findLaneOf(items: Items, id: string): string | null {
  if (id in items.cards) return id;
  const lane = items.lanes.find((l) => items.cards[l]?.includes(id));
  return lane ?? null;
}

/** Insert `activeId` into a lane's card list before `overId` (append when
 * `overId` is the lane itself / not found). `below` = pointer is past the
 * over item's midpoint → insert after it. */
export function insertCardInto(
  cards: string[],
  activeId: string,
  overId: string,
  below: boolean,
): string[] {
  const rest = cards.filter((id) => id !== activeId);

  const overIndex = cards.indexOf(overId);
  if (overIndex === -1) return [...rest, activeId];
  const at = Math.min(overIndex + (below ? 1 : 0), rest.length);
  return [...rest.slice(0, at), activeId, ...rest.slice(at)];
}

/** Commit a drop against the frozen snapshot: ONE mutation (lane reorder or
 * card move), no-op when the item lands back on itself. */
export function commitDrop(
  snapshot: DragSnapshot,
  items: Items,
  activeId: string,
  overId: string,
  applyMutation: (mutate: (board: KanbanBoard) => KanbanBoard) => void,
): void {
  if (isLaneId(activeId)) {
    const targetLaneId = findLaneOf(items, overId);
    if (!targetLaneId) return;
    // Commit at the ACTIVE lane's final position in the live layout — the
    // hovered lane only validates the drop is on the board (it may already
    // have been shifted away by the live reorder).
    const from = laneIndexFromId(activeId);
    const to = items.lanes.indexOf(activeId);
    if (from !== -1 && to !== -1 && from !== to) {
      applyMutation((b) => moveLane(b, from, to));
    }
    return;
  }
  const origin = snapshot.cards.get(activeId);
  const targetLaneId = findLaneOf(items, overId);
  if (!origin || !targetLaneId) return;
  const toLaneIndex = items.lanes.indexOf(targetLaneId);
  const k = items.cards[targetLaneId].indexOf(activeId);
  if (k === -1) return;
  if (toLaneIndex === origin.laneIndex && k === origin.cardOrder) return;
  const targetEntries: LaneEntry[] =
    snapshot.board.lanes[toLaneIndex]?.entries ?? [];
  const toEntry = insertionEntryIndex(
    targetEntries,
    k,
    toLaneIndex === origin.laneIndex ? origin.entryIndex : -1,
  );
  applyMutation((b) =>
    moveCard(b, origin.laneIndex, origin.entryIndex, toLaneIndex, toEntry),
  );
}
