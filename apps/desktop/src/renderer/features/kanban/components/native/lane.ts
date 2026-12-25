/**
 * Native kanban lane column: header chrome, live-ordered cards and the add
 * card affordance. Cards resolve against the whole board so a drag can show
 * the dragged card inside another lane before the drop commits.
 */
import { DisposableStore } from "@workspace/utils/pure";
import type { KanbanBoard, Lane as LaneModel } from "../../types";
import { laneIndexFromId, resolveLaneCards } from "../../lib/dnd";
import { displayTitle } from "../../lib/board";
import { mountNativeAddCardInput, type NativeAddCardInputHandle } from "./addCardInput";
import { mountNativeCard, type NativeCardHandle, type NativeCardOptions } from "./card";
import type { CardMenuTarget } from "./cardMenu";
import { mountNativeColumnHeader, type NativeColumnHeaderHandle } from "./columnHeader";
import { cx } from "./dom";

export interface NativeLaneOptions {
  readonly id: string;
  readonly lane: LaneModel;
  readonly board: KanbanBoard;
  readonly cardIds: readonly string[];
  readonly draggingCardId?: string | null;
  readonly overCardId?: string | null;
  readonly draggingLaneId?: string | null;
  readonly overLaneId?: string | null;
  readonly hideDates: boolean;
  readonly hideTags: boolean;
  readonly laneWidth: number;
  readonly autoEdit?: boolean;
  readonly onToggle: (laneIndex: number, entryIndex: number) => void;
  readonly onRename: (laneIndex: number, entryIndex: number, title: string) => void;
  readonly onRenameLane: (laneIndex: number, title: string) => void;
  readonly onRemoveLane: () => void;
  readonly onAddCard: (title: string) => void;
  readonly onOpenCardMenu: (target: CardMenuTarget) => void;
  readonly onItemPointerDown?: (id: string) => (event: PointerEvent) => void;
  readonly onLaneDragPointerDown?: (event: PointerEvent) => void;
}

export interface NativeLaneHandle {
  readonly element: HTMLElement;
  update(options: NativeLaneOptions): void;
  destroy(): void;
}

export function mountNativeLane(
  initial: NativeLaneOptions,
): NativeLaneHandle {
  let current = initial;
  const disposables = new DisposableStore();
  const section = document.createElement("section");

  const headerWrap = document.createElement("div");
  headerWrap.className = "shrink-0 cursor-grab active:cursor-grabbing";
  disposables.addEventListener(headerWrap, "pointerdown", (event) => {
    current.onLaneDragPointerDown?.(event as PointerEvent);
  });

  const headerHandle: NativeColumnHeaderHandle = mountNativeColumnHeader({
    lane: initial.lane,
    laneIndex: laneIndexFromId(initial.id),
    onRenameLane: (laneIndex, title) => current.onRenameLane(laneIndex, title),
    onRemoveLane: () => current.onRemoveLane(),
    autoEdit: initial.autoEdit,
  });
  headerWrap.appendChild(headerHandle.element);

  const body = document.createElement("div");
  body.className = "min-h-0 flex-1 overflow-y-auto p-2";
  const cardsList = document.createElement("div");
  cardsList.className = "flex flex-col gap-1.5";
  body.appendChild(cardsList);

  const addCard: NativeAddCardInputHandle = mountNativeAddCardInput({
    onAdd: (title) => current.onAddCard(title),
    laneTitle: initial.lane.title,
  });

  section.append(headerWrap, body, addCard.element);

  const cardHandles = new Map<string, NativeCardHandle>();

  const cardOptionsFor = (
    options: NativeLaneOptions,
    resolved: ReturnType<typeof resolveLaneCards>[number],
  ): NativeCardOptions => ({
    id: resolved.cid,
    card: resolved.entry,
    hideDates: options.hideDates,
    hideTags: options.hideTags,
    isDragging: options.draggingCardId === resolved.cid,
    isOver: options.overCardId === resolved.cid,
    onToggle: () => current.onToggle(resolved.laneIndex, resolved.entryIndex),
    onRename: (title) =>
      current.onRename(resolved.laneIndex, resolved.entryIndex, title),
    onOpenMenu: (anchor) =>
      current.onOpenCardMenu({
        cardId: resolved.cid,
        laneIndex: resolved.laneIndex,
        entryIndex: resolved.entryIndex,
        anchor,
        cardTitle: displayTitle(resolved.entry),
      }),
    onDragPointerDown: current.onItemPointerDown?.(resolved.cid),
  });

  const apply = (options: NativeLaneOptions) => {
    current = options;
    const laneIndex = laneIndexFromId(options.id);
    const isDragging = options.draggingLaneId === options.id;
    const isOver =
      options.overLaneId === options.id && Boolean(options.draggingCardId);
    section.setAttribute("data-kanban-lane-id", options.id);
    section.style.width = `${options.laneWidth}px`;
    section.className = cx(
      "group flex h-full shrink-0 flex-col border-r border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]",
      isDragging && "relative z-10 opacity-40",
      isOver && "ring-2 ring-inset ring-[var(--sat-accent-fill)]",
    );

    headerHandle.update({
      lane: options.lane,
      laneIndex,
      onRenameLane: (index, title) => current.onRenameLane(index, title),
      onRemoveLane: () => current.onRemoveLane(),
      autoEdit: options.autoEdit,
    });

    addCard.update({
      onAdd: (title) => current.onAddCard(title),
      laneTitle: options.lane.title,
    });

    const ordered = resolveLaneCards(options.board, options.cardIds);
    const seen = new Set<string>();
    const orderedElements: HTMLElement[] = [];
    for (const resolved of ordered) {
      seen.add(resolved.cid);
      let handle = cardHandles.get(resolved.cid);
      const next = cardOptionsFor(options, resolved);
      if (!handle) {
        handle = mountNativeCard(next);
        cardHandles.set(resolved.cid, handle);
      } else {
        handle.update(next);
      }
      orderedElements.push(handle.element);
    }
    for (const [cid, handle] of Array.from(cardHandles)) {
      if (seen.has(cid)) continue;
      cardHandles.delete(cid);
      handle.destroy();
    }
    let cursor = cardsList.firstChild;
    for (const element of orderedElements) {
      if (element === cursor) {
        cursor = cursor.nextSibling;
      } else {
        cardsList.insertBefore(element, cursor);
      }
    }
  };

  apply(initial);

  return {
    element: section,
    update(next) {
      apply(next);
    },
    destroy() {
      for (const handle of cardHandles.values()) handle.destroy();
      cardHandles.clear();
      headerHandle.destroy();
      addCard.destroy();
      disposables.dispose();
      section.remove();
    },
  };
}
