/**
 * Native scrollable kanban board: reconciles lanes and cards by drag id,
 * hosts the lifted card menu, drag preview overlay and trailing add-lane
 * affordance.
 */
import { prefersReducedMotion } from "@workspace/ui/lib/reducedMotion";
import { ReflowPlayer, type ReflowStep } from "@workspace/ui/lib/reflowPlayer";
import { DisposableStore } from "@workspace/utils/pure";
import type { KanbanBoard } from "../../types";
import { laneIndexFromId, type ActiveDrag, type Items } from "../../lib/dnd";
import type { KanbanDndController } from "../../hooks/kanbanDnd";
import { mountNativeAddLane, type NativeAddLaneHandle } from "./addLane";
import type { CardMenuTarget } from "./cardMenu";
import { mountNativeCardMenu, type NativeCardMenuHandle } from "./cardMenu";
import {
  createCardPreviewElement,
  createLanePreviewElement,
} from "./previews";
import { mountNativeLane, type NativeLaneHandle } from "./lane";

export interface NativeBoardOptions {
  readonly board: KanbanBoard;
  readonly items: Items;
  readonly activeDrag: ActiveDrag | null;
  readonly activeId: string | null;
  readonly overLaneId: string | null;
  readonly overCardId: string | null;
  readonly laneWidth: number;
  readonly newCardPosition?: "append" | "prepend";
  readonly hideDates: boolean;
  readonly hideTags: boolean;
  readonly freshLaneIndex: number | null;
  readonly dnd: KanbanDndController;
  readonly onFreshConsumed: () => void;
  readonly onToggle: (laneIndex: number, entryIndex: number) => void;
  readonly onRename: (
    laneIndex: number,
    entryIndex: number,
    title: string,
  ) => void;
  readonly onRenameLane: (laneIndex: number, title: string) => void;
  readonly onAddCard: (laneIndex: number, title: string) => void;
  readonly onAddLane: (title: string) => void;
  readonly onRemoveLane: (laneIndex: number) => void;
  readonly onArchiveCard: (laneIndex: number, entryIndex: number) => void;
  readonly onDeleteCard: (laneIndex: number, entryIndex: number) => void;
}

export interface NativeBoardHandle {
  readonly element: HTMLDivElement;
  update(options: NativeBoardOptions): void;
  getScrollLeft(): number;
  setScrollLeft(left: number): void;
  scrollToEnd(): void;
  destroy(): void;
}

export function mountNativeBoard(
  initial: NativeBoardOptions,
): NativeBoardHandle {
  let current = initial;
  let lastFreshLaneIndex: number | null = null;
  let boundDnd: KanbanDndController | null = null;
  const disposables = new DisposableStore();
  const laneHandles = new Map<string, NativeLaneHandle>();
  const reflow = new ReflowPlayer(prefersReducedMotion());
  let lastLaneOrder: string[] = [];

  const scrollEl = document.createElement("div");
  scrollEl.className =
    "h-full min-h-0 overflow-x-auto overflow-y-hidden bg-[var(--sat-surface-2)]";
  scrollEl.setAttribute("data-kanban-board", "");

  const strip = document.createElement("div");
  strip.className = "flex h-full min-w-full w-max items-stretch gap-2.5 px-3 py-2.5";

  const addLane: NativeAddLaneHandle = mountNativeAddLane({
    onAdd: (title) => current.onAddLane(title),
    laneWidth: initial.laneWidth,
  });

  scrollEl.append(strip);

  const cardMenu: NativeCardMenuHandle = mountNativeCardMenu({
    onArchive: (laneIndex, entryIndex) =>
      current.onArchiveCard(laneIndex, entryIndex),
    onDelete: (laneIndex, entryIndex) =>
      current.onDeleteCard(laneIndex, entryIndex),
  });

  const scrollToEnd = () => {
    if (!scrollEl.isConnected && typeof scrollEl.scrollTo !== "function") return;
    if (typeof scrollEl.scrollTo === "function") {
      try {
        scrollEl.scrollTo({ left: scrollEl.scrollWidth, behavior: "smooth" });
        return;
      } catch {
        // jsdom lacks a full scroll implementation; fall through to assignment.
      }
    }
    scrollEl.scrollLeft = scrollEl.scrollWidth;
  };

  const renderGhost = (drag: ActiveDrag): HTMLElement =>
    drag.kind === "card"
      ? createCardPreviewElement({
          card: drag.card,
          hideDates: current.hideDates,
          hideTags: current.hideTags,
          elevated: true,
        })
      : createLanePreviewElement(drag.lane);

  const apply = (options: NativeBoardOptions) => {
    current = options;
    if (options.dnd !== boundDnd) {
      boundDnd?.setBoardElement(null);
      boundDnd?.setGhostRenderer(null);
      boundDnd = options.dnd;
      boundDnd.setBoardElement(scrollEl);
      boundDnd.setGhostRenderer(renderGhost);
    }
    if (options.activeDrag && cardMenu.isOpen) cardMenu.close();

    const orderedLaneElements: HTMLElement[] = [];
    const seenLanes = new Set<string>();
    const draggingCardId =
      options.activeDrag?.kind === "card" ? options.activeId : null;
    const draggingLaneId =
      options.activeDrag?.kind === "lane" ? options.activeId : null;

    for (const laneId of options.items.lanes) {
      const laneIndex = laneIndexFromId(laneId);
      const lane = options.board.lanes[laneIndex];
      if (!lane) continue;
      seenLanes.add(laneId);
      const laneOptions = {
        id: laneId,
        lane,
        board: options.board,
        cardIds: options.items.cards[laneId] ?? [],
        draggingCardId,
        draggingLaneId,
        overCardId: options.overCardId,
        overLaneId: options.overLaneId,
        hideDates: options.hideDates,
        hideTags: options.hideTags,
        laneWidth: options.laneWidth,
        newCardPosition: options.newCardPosition ?? "append",
        autoEdit: options.freshLaneIndex === laneIndex,
        onToggle: (li: number, ei: number) => current.onToggle(li, ei),
        onRename: (li: number, ei: number, title: string) =>
          current.onRename(li, ei, title),
        onRenameLane: (li: number, title: string) =>
          current.onRenameLane(li, title),
        onRemoveLane: () =>
          current.onRemoveLane(laneIndexFromId(laneId)),
        onAddCard: (title: string) =>
          current.onAddCard(laneIndexFromId(laneId), title),
        onOpenCardMenu: (target: CardMenuTarget) => cardMenu.open(target),
        onItemPointerDown: options.dnd.onItemPointerDown,
        onLaneDragPointerDown: options.dnd.onItemPointerDown(laneId),
      };
      let handle = laneHandles.get(laneId);
      if (!handle) {
        handle = mountNativeLane(laneOptions);
        laneHandles.set(laneId, handle);
      } else {
        handle.update(laneOptions);
      }
      orderedLaneElements.push(handle.element);
    }
    for (const [laneId, handle] of Array.from(laneHandles)) {
      if (seenLanes.has(laneId)) continue;
      laneHandles.delete(laneId);
      handle.destroy();
    }

    const nextLaneOrder = orderedLaneElements.map(
      (el) => el.dataset.kanbanLaneId ?? "",
    );
    const shouldReflow =
      lastLaneOrder.length > 0 &&
      reflow.keysChanged(lastLaneOrder, nextLaneOrder);
    const laneElements = new Map<string, HTMLElement>();
    for (const [id, handle] of laneHandles) laneElements.set(id, handle.element);
    reflow.setReducedMotion(prefersReducedMotion());
    const before = shouldReflow
      ? reflow.retarget(strip, laneElements, lastLaneOrder)
      : null;

    let cursor = strip.firstChild;
    for (const element of orderedLaneElements) {
      if (element === cursor) {
        cursor = cursor.nextSibling;
      } else {
        strip.insertBefore(element, cursor);
      }
    }
    addLane.update({
      onAdd: (title) => current.onAddLane(title),
      laneWidth: options.laneWidth,
    });
    if (strip.lastChild !== addLane.element) {
      strip.appendChild(addLane.element);
    }

    if (before) {
      const after = reflow.measure(strip, laneElements, nextLaneOrder);
      const steps: ReflowStep[] = [];
      for (const id of nextLaneOrder) {
        const prevRect = before.rects.get(id);
        const nextRect = after.rects.get(id);
        const el = laneElements.get(id);
        if (!prevRect || !nextRect || !el) continue;
        const dx = prevRect.x - nextRect.x;
        const dy = prevRect.y - nextRect.y;
        if (Math.abs(dx) >= 1 || Math.abs(dy) >= 1) {
          steps.push({ element: el, dx, dy });
        }
      }
      if (steps.length > 0) reflow.play(steps);
    }
    lastLaneOrder = nextLaneOrder;

    if (
      options.freshLaneIndex !== null &&
      options.freshLaneIndex !== lastFreshLaneIndex
    ) {
      lastFreshLaneIndex = options.freshLaneIndex;
      scrollToEnd();
      options.onFreshConsumed();
    } else if (options.freshLaneIndex === null) {
      lastFreshLaneIndex = null;
    }
  };

  apply(initial);

  return {
    element: scrollEl,
    update(next) {
      apply(next);
    },
    getScrollLeft() {
      return scrollEl.scrollLeft;
    },
    setScrollLeft(left) {
      scrollEl.scrollLeft = left;
    },
    scrollToEnd,
    destroy() {
      reflow.dispose();
      cardMenu.destroy();
      for (const handle of laneHandles.values()) handle.destroy();
      laneHandles.clear();
      addLane.destroy();
      if (boundDnd) {
        boundDnd.setBoardElement(null);
        boundDnd.setGhostRenderer(null);
      }
      boundDnd = null;
      disposables.dispose();
      strip.remove();
      scrollEl.remove();
    },
  };
}
