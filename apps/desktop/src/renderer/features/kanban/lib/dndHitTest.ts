/**
 * Pure frozen-snapshot hit testing and drop-target calculation for Kanban
 * pointer DnD over `@workspace/ui/lib/dragGeometry` and `dragTarget`.
 */
import {
  clamp,
  insertAlongWithHysteresis,
  rectContains,
  rectOf,
  validRect,
  type DropRect,
} from "@workspace/ui/lib/dragGeometry";
import { DRAG_HYSTERESIS_PX } from "@workspace/ui/lib/dragTarget";
import { findLaneOf, isLaneId, type Items } from "./dnd";

const PILL_THICKNESS_PX = 3;
const CARD_PILL_HEIGHT_PX = 20;
const CARD_PILL_GAP_PX = 3;
const CARD_PILL_INSET_Y_PX = 8;

function arrayMove<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}

export interface KanbanCardSlot {
  readonly id: string;
  readonly rect: DropRect;
}

export interface KanbanLaneSlot {
  readonly id: string;
  readonly laneRect: DropRect;
  readonly bodyEl: HTMLElement | null;
  readonly bodyRect: DropRect;
  readonly cards: readonly KanbanCardSlot[];
}

export interface KanbanHitSnapshot {
  readonly boardRect: DropRect;
  readonly lanes: readonly KanbanLaneSlot[];
}

export interface KanbanDropTarget {
  readonly kind: "card" | "lane";
  readonly laneId: string;
  readonly insertIndex: number;
  readonly indicatorRect: DropRect;
}

export function captureBoardSnapshot(
  boardEl: HTMLElement | null,
): KanbanHitSnapshot {
  if (!boardEl) {
    return {
      boardRect: { x: 0, y: 0, width: 0, height: 0 },
      lanes: [],
    };
  }
  const boardRect = rectOf(boardEl);
  const lanes: KanbanLaneSlot[] = [];
  for (const laneEl of boardEl.querySelectorAll<HTMLElement>(
    "[data-kanban-lane-id]",
  )) {
    const id = laneEl.dataset.kanbanLaneId;
    if (!id) continue;
    const laneRect = rectOf(laneEl);
    const bodyEl = laneEl.querySelector<HTMLElement>("[data-kanban-lane-body]");
    const bodyRect = bodyEl ? rectOf(bodyEl) : laneRect;
    const cards: KanbanCardSlot[] = [];
    for (const cardEl of laneEl.querySelectorAll<HTMLElement>(
      "[data-kanban-card-id]",
    )) {
      const cardId = cardEl.dataset.kanbanCardId;
      if (!cardId) continue;
      const rect = rectOf(cardEl);
      if (validRect(rect)) cards.push({ id: cardId, rect });
    }
    lanes.push({ id, laneRect, bodyEl, bodyRect, cards });
  }
  return { boardRect, lanes };
}

export function computeKanbanDropTarget(
  hitSnapshot: KanbanHitSnapshot,
  dragId: string,
  x: number,
  y: number,
  previous: KanbanDropTarget | null,
): KanbanDropTarget | null {
  const { lanes, boardRect } = hitSnapshot;
  if (lanes.length === 0) return null;

  if (isLaneId(dragId)) {
    const laneRects = lanes.map((lane) => lane.laneRect);
    const prevIndex = previous?.kind === "lane" ? previous.insertIndex : null;
    const pos = insertAlongWithHysteresis(
      laneRects,
      x,
      "x",
      prevIndex,
      DRAG_HYSTERESIS_PX,
    );
    const laneRef =
      lanes[Math.min(pos.index, lanes.length - 1)] ?? lanes[0]!;
    const top = validRect(boardRect) ? boardRect.y + 8 : laneRef.laneRect.y + 8;
    const height = validRect(boardRect)
      ? Math.max(24, boardRect.height - 16)
      : Math.max(24, laneRef.laneRect.height - 16);
    const indicatorX = validRect(boardRect)
      ? clamp(pos.boundary - 1, boardRect.x + 2, boardRect.x + boardRect.width - 4)
      : pos.boundary - 1;
    return {
      kind: "lane",
      laneId: laneRef.id,
      insertIndex: pos.index,
      indicatorRect: {
        x: indicatorX,
        y: top,
        width: PILL_THICKNESS_PX,
        height,
      },
    };
  }

  const lane = lanes.find((entry) => rectContains(entry.laneRect, x, y));
  if (!lane) return null;
  const bodyRect = validRect(lane.bodyRect) ? lane.bodyRect : lane.laneRect;
  const cardLeft =
    lane.cards.length > 0 ? lane.cards[0]!.rect.x : bodyRect.x + 6;
  const pillX = Math.max(
    lane.laneRect.x + 1,
    cardLeft - PILL_THICKNESS_PX - CARD_PILL_GAP_PX,
  );
  const maxPillY =
    bodyRect.y + Math.max(0, bodyRect.height - CARD_PILL_HEIGHT_PX);

  if (lane.cards.length === 0) {
    return {
      kind: "card",
      laneId: lane.id,
      insertIndex: 0,
      indicatorRect: {
        x: pillX,
        y: clamp(bodyRect.y + 8, bodyRect.y, maxPillY),
        width: PILL_THICKNESS_PX,
        height: Math.min(CARD_PILL_HEIGHT_PX, Math.max(12, bodyRect.height)),
      },
    };
  }

  const prevIndex =
    previous?.kind === "card" && previous.laneId === lane.id
      ? previous.insertIndex
      : null;
  const cardRects = lane.cards.map((card) => card.rect);
  const pos = insertAlongWithHysteresis(
    cardRects,
    y,
    "y",
    prevIndex,
    DRAG_HYSTERESIS_PX,
  );

  let pillY: number;
  let pillHeight: number;
  if (pos.index < lane.cards.length) {
    const targetCard = lane.cards[pos.index]!.rect;
    pillHeight = Math.min(
      CARD_PILL_HEIGHT_PX,
      Math.max(12, targetCard.height - CARD_PILL_INSET_Y_PX * 2),
    );
    pillY = targetCard.y + (targetCard.height - pillHeight) / 2;
  } else {
    const lastCard = lane.cards[lane.cards.length - 1]!.rect;
    pillHeight = Math.min(CARD_PILL_HEIGHT_PX, Math.max(12, bodyRect.height));
    pillY = clamp(
      lastCard.y + lastCard.height + CARD_PILL_INSET_Y_PX,
      bodyRect.y + 2,
      bodyRect.y + Math.max(2, bodyRect.height - pillHeight),
    );
  }

  return {
    kind: "card",
    laneId: lane.id,
    insertIndex: pos.index,
    indicatorRect: {
      x: pillX,
      y: pillY,
      width: PILL_THICKNESS_PX,
      height: pillHeight,
    },
  };
}

export function buildFinalItemsForDrop(
  baseItems: Items,
  dragId: string,
  target: KanbanDropTarget,
): { items: Items; overId: string } | null {
  if (isLaneId(dragId)) {
    const from = baseItems.lanes.indexOf(dragId);
    if (from === -1) return null;
    const adjusted =
      target.insertIndex > from ? target.insertIndex - 1 : target.insertIndex;
    const to = clamp(adjusted, 0, Math.max(0, baseItems.lanes.length - 1));
    if (to === from) return null;
    return {
      items: {
        ...baseItems,
        lanes: arrayMove(baseItems.lanes, from, to),
      },
      overId: target.laneId,
    };
  }

  const originLaneId = findLaneOf(baseItems, dragId);
  if (!originLaneId) return null;
  const targetLaneId = target.laneId;
  const originCards = baseItems.cards[originLaneId] ?? [];
  const targetCards = baseItems.cards[targetLaneId] ?? [];

  if (originLaneId === targetLaneId) {
    const from = originCards.indexOf(dragId);
    if (from === -1) return null;
    const adjusted =
      target.insertIndex > from ? target.insertIndex - 1 : target.insertIndex;
    const to = clamp(adjusted, 0, Math.max(0, originCards.length - 1));
    if (to === from) return null;
    return {
      items: {
        ...baseItems,
        cards: {
          ...baseItems.cards,
          [originLaneId]: arrayMove(originCards, from, to),
        },
      },
      overId: targetLaneId,
    };
  }

  const nextOrigin = originCards.filter((id) => id !== dragId);
  const nextTarget = [...targetCards];
  const at = clamp(target.insertIndex, 0, nextTarget.length);
  nextTarget.splice(at, 0, dragId);
  return {
    items: {
      ...baseItems,
      cards: {
        ...baseItems.cards,
        [originLaneId]: nextOrigin,
        [targetLaneId]: nextTarget,
      },
    },
    overId: targetLaneId,
  };
}
