import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { targetIndexForSlots, type DragSlot } from "@workspace/ui/lib/dragTarget";
import { prefersReducedMotion } from "@workspace/ui/lib/reducedMotion";
import { reorderIds } from "@workspace/ui/components/searchable-picker";
import type { ColumnRect } from "../lib/columnDrag";
import type { BaseColumn } from "../types";

export interface ColumnGhost {
  columnId: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
  dx: number;
  dy: number;
  phase: "tracking" | "settling";
  /** Viewport x of the slot the pill settles into (settling only). */
  settleLeft: number | null;
}

interface PendingDrag {
  columnId: string;
  fromIndex: number;
  originIndex: number;
  startX: number;
  startY: number;
  previewIds: string[];
  activated: boolean;
  origin: { left: number; top: number; width: number; height: number };
  /** Slot geometry frozen at activation; hit-testing reads only this snapshot. */
  slots: DragSlot[];
  /** Frozen per-column widths + first-slot left, for insertion-bar geometry. */
  widths: Map<string, number>;
  originLeft: number;
}

interface UseColumnDragOptions {
  /** Displayed columns (preview order while a preview is active). */
  columns: readonly BaseColumn[];
  /** True committed ids, for change detection at drop. */
  committedIds: readonly string[];
  getHeaderRects: () => ColumnRect[];
  onPreviewOrder: (ids: string[] | null) => void;
  onCommitOrder: (ids: string[]) => void;
}

const DRAG_THRESHOLD_PX = 5;
const SETTLE_FALLBACK_MS = 240;

/**
 * Thresholded pointer drag-to-reorder for table column headers. Under the
 * threshold a pointer press stays a click (sort); past it, a title pill
 * follows the pointer while the owner previews the order live and
 * commits once on drop through the config patch seam. Hit-testing runs on
 * slot geometry frozen at activation, so preview motion cannot oscillate
 * the target.
 */
export function useColumnDrag(options: UseColumnDragOptions) {
  const [ghost, setGhost] = useState<ColumnGhost | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [insertionX, setInsertionX] = useState<number | null>(null);
  const pendingRef = useRef<PendingDrag | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClickRef = useRef(false);
  const latestRef = useRef(options);
  latestRef.current = options;

  const clearGhost = useCallback(() => {
    if (settleTimerRef.current !== null) {
      clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    setGhost(null);
    setInsertionX(null);
  }, []);

  const finishDrag = useCallback(
    (commit: boolean, viaPointerUp = false) => {
      const pending = pendingRef.current;
      if (!pending) return;
      pendingRef.current = null;
      cleanupRef.current?.();
      cleanupRef.current = null;
      setDraggingId(null);
      if (!pending.activated) {
        clearGhost();
        return;
      }
      suppressClickRef.current = true;
      if (viaPointerUp) {
        // The release click follows right away; clearing on a timer keeps
        // suppression from eating a later keyboard activation. Cancel
        // paths retain suppression until the click or next press consumes it.
        suppressTimerRef.current = setTimeout(() => {
          suppressClickRef.current = false;
        }, 0);
      }
      const committedIds = latestRef.current.committedIds;
      const changed = pending.previewIds.join("\u0000") !== committedIds.join("\u0000");
      if (commit && changed) {
        latestRef.current.onCommitOrder(pending.previewIds);
      } else if (!commit) {
        latestRef.current.onPreviewOrder(null);
      }
      if (prefersReducedMotion()) {
        clearGhost();
        return;
      }
      const settleLeft = commit
        ? pending.previewIds
            .slice(0, pending.fromIndex)
            .reduce((sum, id) => sum + (pending.widths.get(id) ?? 0), pending.originLeft)
        : pending.origin.left;
      setGhost((prev) => (prev ? { ...prev, phase: "settling", settleLeft } : prev));
      setInsertionX(null);
      settleTimerRef.current = setTimeout(() => setGhost(null), SETTLE_FALLBACK_MS);
    },
    [clearGhost],
  );

  useEffect(
    () => () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
      if (settleTimerRef.current !== null) clearTimeout(settleTimerRef.current);
      if (suppressTimerRef.current !== null) clearTimeout(suppressTimerRef.current);
      pendingRef.current = null;
    },
    [],
  );

  const consumeClickSuppression = useCallback(() => {
    const suppressed = suppressClickRef.current;
    suppressClickRef.current = false;
    return suppressed;
  }, []);

  const onHeaderPointerDown = useCallback(
    (columnId: string, event: ReactPointerEvent<HTMLElement>, headerEl: HTMLElement) => {
      if (event.button !== 0 || cleanupRef.current) return;
      const { columns } = latestRef.current;
      const fromIndex = columns.findIndex((column) => column.id === columnId);
      if (fromIndex < 0) return;
      clearGhost();
      if (suppressTimerRef.current !== null) clearTimeout(suppressTimerRef.current);
      suppressClickRef.current = false;
      const rect = headerEl.getBoundingClientRect();
      const pending: PendingDrag = {
        columnId,
        fromIndex,
        originIndex: fromIndex,
        startX: event.clientX,
        startY: event.clientY,
        previewIds: columns.map((column) => column.id),
        activated: false,
        origin: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
        slots: [],
        widths: new Map(),
        originLeft: rect.left,
      };
      pendingRef.current = pending;

      const onMove = (moveEvent: PointerEvent) => {
        const current = pendingRef.current;
        if (!current) return;
        const dx = moveEvent.clientX - current.startX;
        const dy = moveEvent.clientY - current.startY;
        if (!current.activated) {
          if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
          const frozenRects = latestRef.current.getHeaderRects();
          current.slots = frozenRects.map((rect) => ({ start: rect.left, size: rect.width }));
          current.widths = new Map(frozenRects.map((rect) => [rect.id, rect.width]));
          current.originLeft = frozenRects[0]?.left ?? current.origin.left;
          if (current.slots.length !== current.previewIds.length) {
            suppressClickRef.current = true;
            finishDrag(false);
            return;
          }
          current.activated = true;
          setDraggingId(current.columnId);
          const label =
            latestRef.current.columns.find((column) => column.id === current.columnId)?.name ??
            current.columnId;
          setGhost({
            columnId: current.columnId,
            label,
            left: current.origin.left,
            top: current.origin.top,
            width: current.origin.width,
            height: current.origin.height,
            dx,
            dy,
            phase: "tracking",
            settleLeft: null,
          });
        } else {
          setGhost((prev) => (prev ? { ...prev, dx, dy } : prev));
        }
        const target = targetIndexForSlots(current.slots, moveEvent.clientX, current.fromIndex);
        if (target !== current.fromIndex) {
          current.previewIds = reorderIds(current.previewIds, current.fromIndex, target);
          current.fromIndex = target;
          latestRef.current.onPreviewOrder(current.previewIds);
        }
        if (target === current.originIndex) {
          setInsertionX(null);
        } else {
          // Preview boundary from frozen widths over the preview order:
          // frozen slot edges describe the pre-drag layout, so they drift
          // from the boundary once columns of unequal width have moved.
          const targetId = current.previewIds[target];
          let edge = current.originLeft;
          for (const id of current.previewIds.slice(0, target)) {
            edge += current.widths.get(id) ?? 0;
          }
          if (target > current.originIndex) edge += current.widths.get(targetId ?? "") ?? 0;
          setInsertionX(edge);
        }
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
      cleanupRef.current = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKeyDown);
      };
    },
    [clearGhost, finishDrag],
  );

  return { ghost, draggingId, insertionX, onHeaderPointerDown, consumeClickSuppression, clearGhost };
}
