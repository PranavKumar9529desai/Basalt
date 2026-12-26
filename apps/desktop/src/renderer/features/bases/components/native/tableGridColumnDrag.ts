/**
 * Pointer drag-to-reorder for native Bases table headers (T38 / #637 proof
 * slice, ADR-0151). Mirrors the legacy `useColumnDrag` contract without React:
 * thresholded pickup, frozen hit-test slots, live preview order, single commit
 * on drop, and click suppression after a drag.
 */
import { reorderIds } from "@workspace/ui/components/searchable-picker";
import { targetIndexForSlots, type DragSlot } from "@workspace/ui/lib/dragTarget";
import type { ColumnRect } from "../../lib/columnDrag";
import type { BaseColumn } from "../../types";

export interface ColumnDragControllerOptions {
  readonly getColumns: () => readonly BaseColumn[];
  readonly getCommittedIds: () => readonly string[];
  readonly getHeaderRects: () => ColumnRect[];
  readonly onPreviewOrder: (ids: string[] | null) => void;
  readonly onCommitOrder: (ids: string[]) => void;
}

export interface ColumnDragController {
  onHeaderPointerDown(
    columnId: string,
    event: PointerEvent,
    headerEl: HTMLElement,
  ): void;
  consumeClickSuppression(): boolean;
  destroy(): void;
}

interface PendingDrag {
  readonly columnId: string;
  readonly sourceEl: HTMLElement;
  targetIndex: number;
  readonly originIndex: number;
  readonly startX: number;
  readonly startY: number;
  readonly columnIds: string[];
  activated: boolean;
  readonly origin: { left: number; top: number; width: number; height: number };
  slots: DragSlot[];
  ghost: HTMLDivElement | null;
  indicator: HTMLDivElement | null;
  shield: HTMLDivElement | null;
}

const DRAG_THRESHOLD_PX = 5;

export function createColumnDragController(
  options: ColumnDragControllerOptions,
): ColumnDragController {
  let pending: PendingDrag | null = null;
  let cleanup: (() => void) | null = null;
  let suppressClick = false;
  let suppressTimer: ReturnType<typeof setTimeout> | null = null;
  let destroyed = false;

  const removeOverlays = (drag: PendingDrag) => {
    drag.ghost?.remove();
    drag.ghost = null;
    drag.indicator?.remove();
    drag.indicator = null;
    drag.shield?.remove();
    drag.shield = null;
    drag.sourceEl.style.opacity = "";
  };

  const positionIndicator = (drag: PendingDrag, targetIndex: number) => {
    if (!drag.indicator || drag.slots.length === 0) return;
    const clamped = Math.max(0, Math.min(drag.slots.length - 1, targetIndex));
    const slot = drag.slots[clamped];
    if (!slot) return;
    // Anchor directly onto the stationary target column's leading/trailing edge.
    const x =
      targetIndex > drag.originIndex ? slot.start + slot.size - 1 : slot.start - 1;
    const clampedX = Math.max(1, Math.min(window.innerWidth - 4, Math.round(x)));
    drag.indicator.style.transform = `translate3d(${clampedX}px, ${Math.round(drag.origin.top + 4)}px, 0)`;
    drag.indicator.style.height = `${Math.max(12, Math.round(drag.origin.height - 8))}px`;
    drag.indicator.style.opacity = targetIndex === drag.originIndex ? "0" : "1";
  };

  const finishDrag = (commit: boolean, viaPointerUp = false) => {
    const drag = pending;
    if (!drag) return;
    pending = null;
    cleanup?.();
    cleanup = null;
    removeOverlays(drag);
    if (!drag.activated) return;
    suppressClick = true;
    if (viaPointerUp) {
      if (suppressTimer !== null) clearTimeout(suppressTimer);
      suppressTimer = setTimeout(() => {
        suppressTimer = null;
        suppressClick = false;
      }, 0);
    }
    const nextIds =
      drag.targetIndex !== drag.originIndex
        ? reorderIds(drag.columnIds, drag.originIndex, drag.targetIndex)
        : drag.columnIds;
    const committed = options.getCommittedIds();
    const changed = nextIds.join("\u0000") !== committed.join("\u0000");
    if (commit && changed) options.onCommitOrder(nextIds);
    else if (!commit) options.onPreviewOrder(null);
  };

  return {
    onHeaderPointerDown(columnId, event, headerEl) {
      if (destroyed || event.button !== 0 || cleanup) return;
      const columns = options.getColumns();
      const fromIndex = columns.findIndex((column) => column.id === columnId);
      if (fromIndex < 0) return;
      if (suppressTimer !== null) {
        clearTimeout(suppressTimer);
        suppressTimer = null;
      }
      suppressClick = false;
      const rect = headerEl.getBoundingClientRect();
      const drag: PendingDrag = {
        columnId,
        sourceEl: headerEl,
        targetIndex: fromIndex,
        originIndex: fromIndex,
        startX: event.clientX,
        startY: event.clientY,
        columnIds: columns.map((column) => column.id),
        activated: false,
        origin: {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        },
        slots: [],
        ghost: null,
        indicator: null,
        shield: null,
      };
      pending = drag;
      const label =
        columns.find((column) => column.id === columnId)?.name ?? columnId;

      const onMove = (moveEvent: PointerEvent) => {
        const current = pending;
        if (!current) return;
        const dx = moveEvent.clientX - current.startX;
        const dy = moveEvent.clientY - current.startY;
        if (!current.activated) {
          if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
          const frozen = options.getHeaderRects();
          current.slots = frozen.map((slot) => ({
            start: slot.left,
            size: slot.width,
          }));
          if (current.slots.length !== current.columnIds.length) {
            suppressClick = true;
            finishDrag(false);
            return;
          }
          current.activated = true;
          current.sourceEl.style.opacity = "0.45";
          const ghost = document.createElement("div");
          ghost.setAttribute("data-column-drag-ghost", current.columnId);
          ghost.setAttribute("aria-hidden", "true");
          ghost.className =
            "pointer-events-none fixed left-0 top-0 z-[80] flex items-center truncate rounded-[var(--sat-radius-sm)] border border-[color-mix(in_oklch,var(--sat-text-primary)_10%,var(--sat-layout-border))] bg-[var(--sat-surface-3)] px-3 shadow-md sat-type-compact font-medium text-[var(--sat-text-primary)]";
          ghost.style.width = `${current.origin.width}px`;
          ghost.style.height = `${current.origin.height}px`;
          ghost.style.opacity = "0.94";
          ghost.textContent = label;
          document.body.appendChild(ghost);
          current.ghost = ghost;

          const shield = document.createElement("div");
          shield.setAttribute("aria-hidden", "true");
          shield.className = "fixed inset-0 z-[75] cursor-grabbing";
          document.body.appendChild(shield);
          current.shield = shield;

          const indicator = document.createElement("div");
          indicator.setAttribute("data-column-drop-indicator", "");
          indicator.setAttribute("aria-hidden", "true");
          indicator.className =
            "pointer-events-none fixed left-0 top-0 z-[95] w-[3px] rounded-[var(--sat-radius-pill)] bg-[var(--sat-accent-primary)] transition-opacity duration-75";
          document.body.appendChild(indicator);
          current.indicator = indicator;
          positionIndicator(current, current.targetIndex);
        }
        if (current.ghost) {
          current.ghost.style.transform = `translate3d(${current.origin.left + dx}px, ${current.origin.top}px, 0)`;
        }
        const target = targetIndexForSlots(
          current.slots,
          moveEvent.clientX,
          current.targetIndex,
        );
        current.targetIndex = target;
        positionIndicator(current, target);
      };
      const onUp = () => finishDrag(true, true);
      const onCancel = () => finishDrag(false);
      const onKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key !== "Escape") return;
        keyEvent.preventDefault();
        finishDrag(false);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKeyDown);
      cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKeyDown);
      };
    },
    consumeClickSuppression() {
      const suppressed = suppressClick;
      suppressClick = false;
      return suppressed;
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      finishDrag(false);
      if (suppressTimer !== null) clearTimeout(suppressTimer);
      suppressTimer = null;
    },
  };
}
