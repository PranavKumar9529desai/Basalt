/**
 * Kanban pointer DnD — the `useFileDrag`/`useTabDnD` session pattern
 * (ADR-050 §2.5 fallback: no @dnd-kit, no HTML5 drag, which WebKitGTK
 * blocks). A drag starts only after the pointer travels past 5 px, window
 * listeners outlive the leaf, and the drop is committed through the same
 * `applyMutation` seam as every other edit (mutation layer is DnD-agnostic).
 *
 * Targets resolve at pointermove from the DOM (`data-kanban-card` /
 * `data-kanban-lane`), so the board never re-renders per move; the drop
 * line only appears at the indicator index. Card drags drop before/after a
 * card or at a lane's end; lane-header drags reorder lanes.
 */

import { useCallback, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { KanbanBoard } from "../types";
import { cardAt } from "./board";
import { moveCard, moveLane } from "./board";

const DRAG_THRESHOLD_PX = 5;

export type DragSession =
  | { kind: "card"; fromLane: number; fromEntry: number; label: string }
  | { kind: "lane"; fromLane: number; label: string };

export type DropIndicator =
  | { kind: "card"; laneIndex: number; entryIndex: number }
  | { kind: "lane"; laneIndex: number };

export interface DragGhost {
  x: number;
  y: number;
  label: string;
}

export interface CardDragHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
}

export interface LaneDragHandlers {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
}

export interface UseKanbanDndOptions {
  board: KanbanBoard;
  applyMutation: (mutate: (board: KanbanBoard) => KanbanBoard) => void;
}

export interface KanbanDnd {
  drag: DragSession | null;
  indicator: DropIndicator | null;
  ghost: DragGhost | null;
  /** Attach to a card's root element. */
  cardHandlers: (laneIndex: number, entryIndex: number) => CardDragHandlers;
  /** Attach to a lane header (the whole header is the reorder handle). */
  laneHeaderHandlers: (laneIndex: number) => LaneDragHandlers;
}

/** Append sentinel — beyond `entries.length` clamps to a lane-end insert. */
const LANE_END = Number.MAX_SAFE_INTEGER;

function resolveDropTarget(
  x: number,
  y: number,
  kind: DragSession["kind"],
): DropIndicator | null {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;

  if (kind === "lane") {
    // Lane reorder: any lane element (header, cards, background) is a target
    // lane; the drop column snaps to its left edge.
    const laneEl = el.closest<HTMLElement>("[data-kanban-lane]");
    return laneEl
      ? { kind: "lane" as const, laneIndex: Number(laneEl.dataset.lane) }
      : null;
  }

  // Card drag: prefer a card boundary, else the enclosing lane → lane end.
  const cardEl = el.closest<HTMLElement>("[data-kanban-card]");
  if (cardEl) {
    const laneIndex = Number(cardEl.dataset.lane);
    const entryIndex = Number(cardEl.dataset.entry);
    const rect = cardEl.getBoundingClientRect();
    const after = y > rect.top + rect.height / 2;
    return {
      kind: "card" as const,
      laneIndex,
      entryIndex: after ? entryIndex + 1 : entryIndex,
    };
  }
  const laneEl = el.closest<HTMLElement>("[data-kanban-lane]");
  if (laneEl) {
    return {
      kind: "card" as const,
      laneIndex: Number(laneEl.dataset.lane),
      entryIndex: LANE_END,
    };
  }
  return null;
}

function swallowClickAfterDrag(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
}

export function useKanbanDnd({
  board,
  applyMutation,
}: UseKanbanDndOptions): KanbanDnd {
  const [drag, setDrag] = useState<DragSession | null>(null);
  const [indicator, setIndicator] = useState<DropIndicator | null>(null);
  const [ghost, setGhost] = useState<DragGhost | null>(null);

  const dragRef = useRef<DragSession | null>(null);
  const pendingRef = useRef<{ startX: number; startY: number } | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const endSession = useCallback(() => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    pendingRef.current = null;
    dragRef.current = null;
    setDrag(null);
    setIndicator(null);
    setGhost(null);
  }, []);

  const commitDrop = useCallback(
    (session: DragSession, target: DropIndicator) => {
      if (session.kind === "lane") {
        if (target.kind === "lane" && target.laneIndex !== session.fromLane) {
          applyMutation((b) => moveLane(b, session.fromLane, target.laneIndex));
        }
        return;
      }
      if (target.kind !== "card") return;
      const sameSpot =
        target.laneIndex === session.fromLane &&
        (target.entryIndex === session.fromEntry ||
          target.entryIndex === session.fromEntry + 1);
      if (sameSpot) return; // dropped on itself / directly after itself
      applyMutation((b) =>
        moveCard(
          b,
          session.fromLane,
          session.fromEntry,
          target.laneIndex,
          target.entryIndex,
        ),
      );
    },
    [applyMutation],
  );

  const begin = useCallback(
    (event: ReactPointerEvent<HTMLElement>, session: DragSession) => {
      if (event.button !== 0 || dragRef.current || pendingRef.current) return;
      if (cleanupRef.current) {
        endSession();
        return;
      }
      pendingRef.current = { startX: event.clientX, startY: event.clientY };

      const onPointerMove = (e: globalThis.PointerEvent) => {
        if (!pendingRef.current) return;
        if (!dragRef.current) {
          const dx = e.clientX - pendingRef.current.startX;
          const dy = e.clientY - pendingRef.current.startY;
          if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) {
            return;
          }
          dragRef.current = session;
          setDrag(session);
        }
        setGhost({ x: e.clientX, y: e.clientY, label: session.label });
        setIndicator(resolveDropTarget(e.clientX, e.clientY, session.kind));
      };

      const onPointerUp = (e: globalThis.PointerEvent) => {
        if (!pendingRef.current) return;
        if (dragRef.current) {
          setGhost({ x: e.clientX, y: e.clientY, label: session.label });
          const target = resolveDropTarget(e.clientX, e.clientY, session.kind);
          if (target) commitDrop(session, target);
          // Swallow the synthetic click after a real drag so a drop does not
          // also toggle/rename the card (or open the lane under the cursor).
          window.addEventListener("click", swallowClickAfterDrag, {
            capture: true,
            once: true,
          });
        }
        endSession();
      };

      const onPointerCancel = () => {
        if (pendingRef.current) endSession();
      };

      const onWindowBlur = () => {
        if (pendingRef.current) endSession();
      };

      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape" && pendingRef.current) endSession();
      };

      const onSelectStart = (e: Event) => {
        if (dragRef.current) e.preventDefault();
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerCancel);
      window.addEventListener("blur", onWindowBlur);
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("selectstart", onSelectStart);
      cleanupRef.current = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onPointerCancel);
        window.removeEventListener("blur", onWindowBlur);
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("selectstart", onSelectStart);
      };
    },
    [commitDrop, endSession],
  );

  const cardHandlers = useCallback(
    (laneIndex: number, entryIndex: number): CardDragHandlers => ({
      onPointerDown: (event) => {
        const card = cardAt(board.lanes[laneIndex]?.entries ?? [], entryIndex);
        if (!card) return;
        const label = card.title_raw.replace(/\s*\^[a-zA-Z0-9-]+\s*$/, "");
        begin(event, {
          kind: "card",
          fromLane: laneIndex,
          fromEntry: entryIndex,
          label,
        });
      },
    }),
    [board, begin],
  );

  const laneHeaderHandlers = useCallback(
    (laneIndex: number): LaneDragHandlers => ({
      onPointerDown: (event) => {
        const lane = board.lanes[laneIndex];
        if (!lane) return;
        begin(event, { kind: "lane", fromLane: laneIndex, label: lane.title });
      },
    }),
    [board, begin],
  );

  return { drag, indicator, ghost, cardHandlers, laneHeaderHandlers };
}