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
  /** Real cell texts of the visible rows at pickup, top to bottom. */
  cells: string[];
  left: number;
  top: number;
  width: number;
  /** Full panel height (header to table bottom), clipped by the viewport. */
  panelHeight: number;
  headerHeight: number;
  cellHeight: number;
  dx: number;
  phase: "tracking" | "settling";
  /** Viewport x of the slot the panel settles into (settling only). */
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
}

interface UseColumnDragOptions {
  columns: readonly BaseColumn[];
  cellHeight: number;
  getHeaderRects: () => ColumnRect[];
  getPanelHeight: (top: number) => number;
  getColumnCells: (columnId: string) => string[];
  onPreviewOrder: (ids: string[] | null) => void;
  onCommitOrder: (ids: string[]) => void;
}

const DRAG_THRESHOLD_PX = 5;
const SETTLE_FALLBACK_MS = 240;

/**
 * Thresholded pointer drag-to-reorder for table column headers. Under the
 * threshold a pointer press stays a click (sort); past it, a solid column
 * panel follows the pointer while the owner previews the order live and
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
    (commit: boolean) => {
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
      const committedIds = latestRef.current.columns.map((column) => column.id);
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
        ? (pending.slots[pending.fromIndex]?.start ?? pending.origin.left)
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
      if (event.button !== 0) return;
      const { columns } = latestRef.current;
      const fromIndex = columns.findIndex((column) => column.id === columnId);
      if (fromIndex < 0) return;
      clearGhost();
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
      };
      pendingRef.current = pending;

      const onMove = (moveEvent: PointerEvent) => {
        const current = pendingRef.current;
        if (!current) return;
        const dx = moveEvent.clientX - current.startX;
        const dy = moveEvent.clientY - current.startY;
        if (!current.activated) {
          if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
          current.activated = true;
          current.slots = latestRef.current
            .getHeaderRects()
            .map((rect) => ({ start: rect.left, size: rect.width }));
          setDraggingId(current.columnId);
          const label =
            latestRef.current.columns.find((column) => column.id === current.columnId)?.name ??
            current.columnId;
          const cells = latestRef.current.getColumnCells(current.columnId);
          const cellHeight = latestRef.current.cellHeight;
          setGhost({
            columnId: current.columnId,
            label,
            cells,
            left: current.origin.left,
            top: current.origin.top,
            width: current.origin.width,
            panelHeight: Math.min(
              latestRef.current.getPanelHeight(current.origin.top),
              current.origin.height + cells.length * cellHeight,
            ),
            headerHeight: current.origin.height,
            cellHeight,
            dx: 0,
            phase: "tracking",
            settleLeft: null,
          });
        }
        setGhost((prev) => (prev ? { ...prev, dx } : prev));
        const target = targetIndexForSlots(current.slots, moveEvent.clientX, current.fromIndex);
        if (target !== current.fromIndex) {
          current.previewIds = reorderIds(current.previewIds, current.fromIndex, target);
          current.fromIndex = target;
          latestRef.current.onPreviewOrder(current.previewIds);
        }
        const slot = current.slots[target];
        setInsertionX(
          slot && target !== current.originIndex
            ? target > current.originIndex
              ? slot.start + slot.size
              : slot.start
            : null,
        );
      };
      const onUp = () => finishDrag(true);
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
