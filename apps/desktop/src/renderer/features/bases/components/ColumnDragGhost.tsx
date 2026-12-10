import { useLayoutEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@workspace/ui/lib/reducedMotion";
import type { ColumnGhost } from "../hooks/useColumnDrag";

const PICKUP_MS = 200;
const SETTLE_MS = 180;
const FLIP_EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";

export interface ColumnDragGhostProps {
  ghost: ColumnGhost;
  onSettleComplete: () => void;
}

/**
 * The dragged column as a solid lifted panel: header plus its real cells,
 * pickup-expanding from header height, tracking the pointer 1:1, and
 * settling back into its slot with a fade on drop — the same lifecycle as
 * the card drag overlay, rotated to the column axis.
 */
export function ColumnDragGhost({ ghost, onSettleComplete }: ColumnDragGhostProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const pickupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleDoneRef = useRef(false);
  const isSettling = ghost.phase === "settling";
  const headerRatio = ghost.panelHeight > 0 ? ghost.headerHeight / ghost.panelHeight : 1;

  useLayoutEffect(() => {
    if (prefersReducedMotion()) {
      setCollapsed(true);
      setTracking(true);
      return;
    }
    const rafId = requestAnimationFrame(() => setCollapsed(true));
    pickupTimerRef.current = setTimeout(() => setTracking(true), PICKUP_MS);
    return () => {
      cancelAnimationFrame(rafId);
      if (pickupTimerRef.current !== null) clearTimeout(pickupTimerRef.current);
    };
  }, []);

  useLayoutEffect(() => {
    if (!isSettling) {
      setExpanded(false);
      settleDoneRef.current = false;
      return;
    }
    if (prefersReducedMotion()) {
      onSettleComplete();
      return;
    }
    const rafId = requestAnimationFrame(() => setExpanded(true));
    return () => cancelAnimationFrame(rafId);
  }, [isSettling, onSettleComplete]);

  let tx: number;
  let sy = 1;
  let transition = "none";
  if (isSettling) {
    tx = expanded ? (ghost.settleLeft ?? ghost.left) : ghost.left + ghost.dx;
    sy = expanded ? headerRatio : 1;
    if (expanded) {
      transition = `transform ${SETTLE_MS}ms ${FLIP_EASING}, opacity ${SETTLE_MS}ms ease-out`;
    }
  } else if (!collapsed) {
    tx = ghost.left;
    sy = headerRatio;
  } else {
    tx = ghost.left + ghost.dx;
    sy = 1;
    if (!tracking) transition = `transform ${PICKUP_MS}ms ${FLIP_EASING}`;
  }

  return (
    <div
      data-column-drag-ghost={ghost.columnId}
      aria-hidden="true"
      onTransitionEnd={(event) => {
        if (event.propertyName !== "transform") return;
        if (isSettling && expanded && !settleDoneRef.current) {
          settleDoneRef.current = true;
          onSettleComplete();
        }
      }}
      className="pointer-events-none fixed left-0 top-0 z-[80] flex flex-col overflow-hidden rounded-lg border border-[color-mix(in_srgb,var(--sat-text-primary)_8%,var(--sat-layout-border))] bg-[var(--sat-surface-3)] shadow-lg"
      style={{
        width: ghost.width,
        height: ghost.panelHeight,
        transform: `translate3d(${tx}px, ${ghost.top}px, 0) scale(1, ${sy})`,
        transformOrigin: "top left",
        transition,
        opacity: isSettling && expanded ? 0 : 0.97,
        willChange: "transform, opacity",
      }}
    >
      <div
        className="flex shrink-0 items-center truncate border-b border-[var(--sat-layout-border)] px-3 sat-type-compact font-medium text-[var(--sat-text-primary)]"
        style={{ height: ghost.headerHeight }}
      >
        <span className="truncate">{ghost.label}</span>
      </div>
      {ghost.cells.map((cell, index) => (
        <div
          key={index}
          className="flex shrink-0 items-center truncate border-b border-[var(--sat-layout-border)]/45 px-3 sat-type-compact text-[var(--sat-text-secondary)]"
          style={{ height: ghost.cellHeight }}
        >
          <span className="truncate">{cell}</span>
        </div>
      ))}
    </div>
  );
}
