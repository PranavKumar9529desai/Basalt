import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { targetIndexForSlots, type DragSlot } from "@workspace/ui/lib/dragTarget";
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
}

interface PendingDrag {
  columnId: string;
  fromIndex: number;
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
  getHeaderRects: () => ColumnRect[];
  onPreviewOrder: (ids: string[] | null) => void;
  onCommitOrder: (ids: string[]) => void;
}

const DRAG_THRESHOLD_PX = 5;

/**
 * Thresholded pointer drag-to-reorder for table column headers. Under the
 * threshold a pointer press stays a click (sort); past it, a ghost follows
 * the pointer while the owner previews the order live and commits once on
 * drop through the config patch seam.
 */
export function useColumnDrag(options: UseColumnDragOptions) {
  const [ghost, setGhost] = useState<ColumnGhost | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const pendingRef = useRef<PendingDrag | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);
  const latestRef = useRef(options);
  latestRef.current = options;

  const finishDrag = useCallback((commit: boolean) => {
    const pending = pendingRef.current;
    if (!pending) return;
    pendingRef.current = null;
    cleanupRef.current?.();
    cleanupRef.current = null;
    setGhost(null);
    setDraggingId(null);
    if (!pending.activated) return;
    suppressClickRef.current = true;
    const committedIds = latestRef.current.columns.map((column) => column.id);
    const changed = pending.previewIds.join("\u0000") !== committedIds.join("\u0000");
    if (commit && changed) {
      latestRef.current.onCommitOrder(pending.previewIds);
    } else {
      latestRef.current.onPreviewOrder(null);
    }
  }, []);

  useEffect(
    () => () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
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
      suppressClickRef.current = false;
      const rect = headerEl.getBoundingClientRect();
      const pending: PendingDrag = {
        columnId,
        fromIndex,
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
        }
        const label =
          latestRef.current.columns.find((column) => column.id === current.columnId)?.name ??
          current.columnId;
        setGhost({ columnId: current.columnId, label, ...current.origin, dx, dy });
        const target = targetIndexForSlots(current.slots, moveEvent.clientX, current.fromIndex);
        if (target !== current.fromIndex) {
          current.previewIds = reorderIds(current.previewIds, current.fromIndex, target);
          current.fromIndex = target;
          latestRef.current.onPreviewOrder(current.previewIds);
        }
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
    [finishDrag],
  );

  return { ghost, draggingId, onHeaderPointerDown, consumeClickSuppression };
}
