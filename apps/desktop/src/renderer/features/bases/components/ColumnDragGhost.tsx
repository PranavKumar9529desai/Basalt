import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
 * The dragged column as a tab-strip pill: just the lifted title pill,
 * pickup-scaling in on grab and settling back into its slot with a fade
 * on drop — the same lifecycle as the card drag overlay, reduced to the
 * pill the tab strip already uses for dragged tabs.
 */
export function ColumnDragGhost({ ghost, onSettleComplete }: ColumnDragGhostProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const pickupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleDoneRef = useRef(false);
  const isSettling = ghost.phase === "settling";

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

  if (typeof document === "undefined") return null;

  let tx: number;
  let ty: number;
  let scale = 1;
  let transition = "none";
  if (isSettling) {
    tx = expanded ? (ghost.settleLeft ?? ghost.left) : ghost.left + ghost.dx;
    ty = expanded ? ghost.top : ghost.top + ghost.dy;
    scale = expanded ? 0.92 : 1;
    if (expanded) {
      transition = `transform ${SETTLE_MS}ms ${FLIP_EASING}, opacity ${SETTLE_MS}ms ease-out`;
    }
  } else if (!collapsed) {
    tx = ghost.left;
    ty = ghost.top;
    scale = 0.92;
  } else {
    tx = ghost.left + ghost.dx;
    ty = ghost.top + ghost.dy;
    scale = 1;
    if (!tracking) transition = `transform ${PICKUP_MS}ms ${FLIP_EASING}`;
  }

  return createPortal(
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
      className="pointer-events-none fixed left-0 top-0 z-[80] flex items-center truncate rounded-[var(--sat-radius-sm)] border border-[color-mix(in_srgb,var(--sat-text-primary)_8%,var(--sat-layout-border))] bg-[var(--sat-surface-3)] px-3 shadow-lg"
      style={{
        width: ghost.width,
        height: ghost.height,
        transform: `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`,
        transformOrigin: "top left",
        transition,
        opacity: isSettling && expanded ? 0 : 0.97,
        willChange: "transform, opacity",
      }}
    >
      <span className="truncate sat-type-compact font-medium text-[var(--sat-text-primary)]">
        {ghost.label}
      </span>
    </div>,
    document.body,
  );
}
