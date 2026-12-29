/**
 * Edge auto-scroll helper for Kanban pointer DnD. Schedules rAF ticks only
 * when the pointer is inside an edge band of a container that can actually
 * scroll in that direction, and stops immediately at scroll walls.
 */
import { validRect } from "@workspace/ui/lib/dragGeometry";
import type { KanbanDropTarget, KanbanHitSnapshot } from "../lib/dndHitTest";

const AUTO_SCROLL_EDGE_PX = 40;
const AUTO_SCROLL_STEP_PX = 12;

function canScrollX(el: HTMLElement, dir: -1 | 1): boolean {
  return dir < 0
    ? el.scrollLeft > 0
    : el.scrollLeft < el.scrollWidth - el.clientWidth;
}

function canScrollY(el: HTMLElement, dir: -1 | 1): boolean {
  return dir < 0
    ? el.scrollTop > 0
    : el.scrollTop < el.scrollHeight - el.clientHeight;
}

export interface KanbanAutoScrollDeps {
  getBoardEl: () => HTMLElement | null;
  getSnapshot: () => KanbanHitSnapshot;
  refreshSnapshot: () => KanbanHitSnapshot;
  getTarget: () => KanbanDropTarget | null;
  getPointer: () => { x: number; y: number } | null;
  isActive: () => boolean;
  onScrolled: (x: number, y: number) => void;
}

export interface KanbanAutoScrollController {
  ensure(): void;
  cancel(): void;
  isSelfScrolling(): boolean;
}

export function createKanbanAutoScroll(
  deps: KanbanAutoScrollDeps,
): KanbanAutoScrollController {
  let frame = 0;
  let selfScrolling = false;

  const isScrollableEdge = (x: number, y: number): boolean => {
    const snap = deps.getSnapshot();
    const boardEl = deps.getBoardEl();
    if (boardEl && validRect(snap.boardRect)) {
      if (x < snap.boardRect.x + AUTO_SCROLL_EDGE_PX && canScrollX(boardEl, -1)) {
        return true;
      }
      if (
        x > snap.boardRect.x + snap.boardRect.width - AUTO_SCROLL_EDGE_PX &&
        canScrollX(boardEl, 1)
      ) {
        return true;
      }
    }
    const target = deps.getTarget();
    if (target?.kind === "card") {
      const lane = snap.lanes.find((entry) => entry.id === target.laneId);
      const bodyEl = lane?.bodyEl;
      if (bodyEl && lane && validRect(lane.bodyRect)) {
        if (y < lane.bodyRect.y + AUTO_SCROLL_EDGE_PX && canScrollY(bodyEl, -1)) {
          return true;
        }
        if (
          y > lane.bodyRect.y + lane.bodyRect.height - AUTO_SCROLL_EDGE_PX &&
          canScrollY(bodyEl, 1)
        ) {
          return true;
        }
      }
    }
    return false;
  };

  const tick = () => {
    frame = 0;
    const pointer = deps.getPointer();
    if (!deps.isActive() || !pointer) return;

    let scrolledX = false;
    let scrolledY = false;
    const boardEl = deps.getBoardEl();
    const snap = deps.getSnapshot();

    selfScrolling = true;
    try {
      if (boardEl && validRect(snap.boardRect)) {
        if (
          pointer.x < snap.boardRect.x + AUTO_SCROLL_EDGE_PX &&
          canScrollX(boardEl, -1)
        ) {
          const prev = boardEl.scrollLeft;
          boardEl.scrollLeft -= AUTO_SCROLL_STEP_PX;
          if (boardEl.scrollLeft !== prev) scrolledX = true;
        } else if (
          pointer.x >
            snap.boardRect.x + snap.boardRect.width - AUTO_SCROLL_EDGE_PX &&
          canScrollX(boardEl, 1)
        ) {
          const prev = boardEl.scrollLeft;
          boardEl.scrollLeft += AUTO_SCROLL_STEP_PX;
          if (boardEl.scrollLeft !== prev) scrolledX = true;
        }
      }

      const activeSnap = scrolledX ? deps.refreshSnapshot() : snap;
      const target = deps.getTarget();
      if (target?.kind === "card") {
        const lane = activeSnap.lanes.find((entry) => entry.id === target.laneId);
        const bodyEl = lane?.bodyEl;
        if (bodyEl && lane && validRect(lane.bodyRect)) {
          if (
            pointer.y < lane.bodyRect.y + AUTO_SCROLL_EDGE_PX &&
            canScrollY(bodyEl, -1)
          ) {
            const prev = bodyEl.scrollTop;
            bodyEl.scrollTop -= AUTO_SCROLL_STEP_PX;
            if (bodyEl.scrollTop !== prev) scrolledY = true;
          } else if (
            pointer.y >
              lane.bodyRect.y + lane.bodyRect.height - AUTO_SCROLL_EDGE_PX &&
            canScrollY(bodyEl, 1)
          ) {
            const prev = bodyEl.scrollTop;
            bodyEl.scrollTop += AUTO_SCROLL_STEP_PX;
            if (bodyEl.scrollTop !== prev) scrolledY = true;
          }
        }
      }
    } finally {
      // Clear on a microtask so synchronous/queued scroll events triggered by our writes stay ignored.
      queueMicrotask(() => {
        selfScrolling = false;
      });
    }

    if (scrolledX || scrolledY) {
      if (scrolledY) deps.refreshSnapshot();
      deps.onScrolled(pointer.x, pointer.y);
      if (isScrollableEdge(pointer.x, pointer.y)) {
        frame = requestAnimationFrame(tick);
      }
    }
  };

  return {
    ensure() {
      const pointer = deps.getPointer();
      if (
        frame ||
        !deps.isActive() ||
        !pointer ||
        typeof requestAnimationFrame !== "function"
      ) {
        return;
      }
      if (isScrollableEdge(pointer.x, pointer.y)) {
        frame = requestAnimationFrame(tick);
      }
    },
    cancel() {
      if (frame && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(frame);
      }
      frame = 0;
    },
    isSelfScrolling() {
      return selfScrolling;
    },
  };
}
