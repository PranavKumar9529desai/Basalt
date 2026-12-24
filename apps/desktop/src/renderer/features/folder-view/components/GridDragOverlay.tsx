import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@workspace/ui/components/icons";
import { cn } from "@workspace/ui/lib/utils";
import { prefersReducedMotion } from "@workspace/ui/lib/reducedMotion";
import type { ActiveGridDrag, SettlingGridDrag } from "../lib/gridDrag";

const MINI_PAPER_WIDTH = 110;
const MINI_PAPER_HEIGHT = 123;
const MINI_PILL_WIDTH = 220;
const MINI_PILL_HEIGHT = 40;
const PICKUP_MS = 200;
const SETTLE_MS = 180;
const FLIP_EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const SKELETON_LINE_COUNT = 9;

interface SkeletonLineSpec {
  widthPct: number;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildSkeletonSpec(seedKey: string): {
  titleWidthPct: number;
  lines: SkeletonLineSpec[];
} {
  let state = hashSeed(seedKey) || 1;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 7;
    state ^= state << 17;
    return (state >>> 0) / 4294967296;
  };
  const titleWidthPct = Math.round((0.42 + 0.3 * next()) * 100);
  const lines: SkeletonLineSpec[] = [];
  for (let i = 0; i < SKELETON_LINE_COUNT; i += 1) {
    const ratio = next() < 0.2 ? 0.3 + 0.3 * next() : 0.72 + 0.28 * next();
    lines.push({ widthPct: Math.round(ratio * 100) });
  }
  return { titleWidthPct, lines };
}

export interface GridDragOverlayProps {
  dragState: ActiveGridDrag | null;
  settlingDrag: SettlingGridDrag | null;
  label: string;
  onSettleComplete: () => void;
}

/**
 * Pointer-driven FLIP drag overlay for grid cards.
 * Morphs from the source card's DOMRect into a cursor-anchored miniature
 * document card, tracks 1:1 during drag, and reverse-expands on drop/cancel.
 */
export function GridDragOverlay({
  dragState,
  settlingDrag,
  label,
  onSettleComplete,
}: GridDragOverlayProps) {
  const active = dragState ?? settlingDrag;
  const sourcePath = active?.sourcePath ?? null;
  const activeDragPath = dragState?.sourcePath ?? null;
  const isSettling = dragState === null && settlingDrag !== null;

  const [collapsed, setCollapsed] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const pickupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settleDoneRef = useRef(false);

  useLayoutEffect(() => {
    if (activeDragPath === null) {
      setCollapsed(false);
      setTracking(false);
      if (pickupTimerRef.current !== null) {
        clearTimeout(pickupTimerRef.current);
        pickupTimerRef.current = null;
      }
      return;
    }

    if (prefersReducedMotion()) {
      setCollapsed(true);
      setTracking(true);
      return;
    }

    setCollapsed(false);
    setTracking(false);
    const rafId = requestAnimationFrame(() => {
      setCollapsed(true);
    });
    pickupTimerRef.current = setTimeout(() => {
      pickupTimerRef.current = null;
      setTracking(true);
    }, PICKUP_MS);

    return () => {
      cancelAnimationFrame(rafId);
      if (pickupTimerRef.current !== null) {
        clearTimeout(pickupTimerRef.current);
        pickupTimerRef.current = null;
      }
    };
  }, [activeDragPath]);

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
    setExpanded(false);
    settleDoneRef.current = false;
    const rafId = requestAnimationFrame(() => {
      setExpanded(true);
    });
    return () => cancelAnimationFrame(rafId);
  }, [isSettling, onSettleComplete, settlingDrag]);

  useEffect(() => {
    return () => {
      if (pickupTimerRef.current !== null) clearTimeout(pickupTimerRef.current);
    };
  }, []);

  const skeleton = useMemo(
    () => buildSkeletonSpec(sourcePath ?? ""),
    [sourcePath],
  );

  if (!active || !sourcePath || typeof document === "undefined") return null;

  const isPill = active.isFolder || active.movingCount > 1;
  const miniWidth = isPill ? MINI_PILL_WIDTH : MINI_PAPER_WIDTH;
  const miniHeight = isPill ? MINI_PILL_HEIGHT : MINI_PAPER_HEIGHT;

  let tx: number;
  let ty: number;
  let sx = 1;
  let sy = 1;
  let transition = "none";

  if (dragState !== null) {
    if (!collapsed) {
      tx = dragState.sourceRect.left;
      ty = dragState.sourceRect.top;
      sx = dragState.sourceRect.width / miniWidth;
      sy = dragState.sourceRect.height / miniHeight;
    } else {
      tx = dragState.currentX + dragState.magneticX - dragState.grabX * miniWidth;
      ty = dragState.currentY + dragState.magneticY - dragState.grabY * miniHeight;
      if (!tracking) {
        transition = `transform ${PICKUP_MS}ms ${FLIP_EASING}`;
      }
    }
  } else if (settlingDrag !== null) {
    if (!expanded) {
      tx = settlingDrag.fromX - settlingDrag.grabX * miniWidth;
      ty = settlingDrag.fromY - settlingDrag.grabY * miniHeight;
    } else {
      tx = settlingDrag.targetRect.left + settlingDrag.targetRect.width / 2 - miniWidth / 2;
      ty = settlingDrag.targetRect.top + settlingDrag.targetRect.height * 0.56 - miniHeight;
      sx = 0.65;
      sy = 0.65;
      transition = `transform ${SETTLE_MS}ms ${FLIP_EASING}, opacity ${SETTLE_MS}ms ease-out`;
    }
  } else {
    return null;
  }

  return createPortal(
    <div
      data-drag-ghost={sourcePath}
      data-drag-phase={isSettling ? "settling" : collapsed ? "active" : "pickup"}
      aria-hidden="true"
      onTransitionEnd={(event) => {
        if (event.propertyName !== "transform") return;
        if (dragState !== null && collapsed && !tracking) {
          setTracking(true);
        } else if (isSettling && expanded && !settleDoneRef.current) {
          settleDoneRef.current = true;
          onSettleComplete();
        }
      }}
      className={cn(
        "pointer-events-none fixed left-0 top-0 z-50 flex overflow-hidden border border-[color-mix(in_oklch,var(--sat-text-primary)_8%,var(--sat-layout-border))] bg-[var(--sat-surface-2)] shadow-lg",
        isPill ? "items-center gap-2 rounded-full px-3" : "flex-col rounded-[10px] px-3 py-3",
      )}
      style={{
        width: miniWidth,
        height: miniHeight,
        transform: `translate3d(${tx}px, ${ty}px, 0) scale(${sx}, ${sy})`,
        transformOrigin: "top left",
        transition,
        opacity: isSettling && expanded ? 0 : 1,
        willChange: "transform, opacity",
      }}
    >
      {isPill ? (
        <div className="flex w-full min-w-0 items-center gap-1.5">
          <Icon
            name={active.isFolder ? "folder" : "file-text"}
            size={14}
            className="shrink-0 text-[var(--sat-text-muted)]"
          />
          <span className="truncate sat-type-micro font-medium text-[var(--sat-text-primary)]">
            {label}
          </span>
          {active.movingCount > 1 && (
            <span
              data-drag-count={active.movingCount}
              className="ml-auto shrink-0 rounded-full bg-[var(--sat-accent-fill)] px-1.5 py-0.5 sat-type-micro tabular-nums text-[var(--sat-text-primary)]"
            >
              {active.movingCount}
            </span>
          )}
        </div>
      ) : (
        <div className="flex h-full w-full flex-col">
          <span
            className="mb-[10px] block h-1 shrink-0 rounded-[2px] bg-[color-mix(in_oklch,var(--sat-text-primary)_55%,transparent)]"
            style={{ width: `${skeleton.titleWidthPct}%` }}
          />
          <div className="flex flex-col gap-[5.5px]">
            {skeleton.lines.map((line, index) => (
              <span
                key={index}
                className="block h-[3px] shrink-0 rounded-[1.5px] bg-[color-mix(in_oklch,var(--sat-text-primary)_11%,transparent)]"
                style={{ width: `${line.widthPct}%` }}
              />
            ))}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
