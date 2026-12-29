import { createIconSvg } from "@workspace/icons";
import { cn } from "@workspace/ui/lib/utils";
import { prefersReducedMotion } from "../../lib/prefersReducedMotion";
import { DisposableStore, type ReadonlySignal } from "@workspace/utils/pure";
import type { ActiveGridDrag, SettlingGridDrag } from "../../lib/gridDrag";

export interface ExternalDropOverlayHandle {
  readonly element: HTMLElement;
  destroy(): void;
}

/** Full-surface cue shown while OS files hover a folder grid or list. */
export function mountExternalDropOverlay(label: string): ExternalDropOverlayHandle {
  const root = document.createElement("div");
  root.dataset.externalDropOverlay = "true";
  root.className =
    "pointer-events-none absolute inset-2 z-40 flex items-center justify-center rounded-[var(--sat-radius-xl)] border-2 border-dashed border-[var(--sat-accent-primary)] bg-[var(--sat-surface-1)]/85 backdrop-blur-[2px]";
  const pill = document.createElement("div");
  pill.className =
    "flex items-center gap-2 rounded-full border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] px-4 py-2 sat-type-compact text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-md)]";
  const icon = createIconSvg("folder", {
    size: 14,
    className: "text-[var(--sat-accent-primary)]",
  });
  if (icon) pill.appendChild(icon);
  const text = document.createElement("span");
  text.textContent = label;
  pill.appendChild(text);
  root.appendChild(pill);
  return {
    element: root,
    destroy() {
      root.remove();
    },
  };
}

const MINI_PAPER_WIDTH = 110;
const MINI_PAPER_HEIGHT = 123;
const MINI_PILL_WIDTH = 220;
const MINI_PILL_HEIGHT = 40;
const PICKUP_MS = 200;
const SETTLE_MS = 180;
const FLIP_EASING = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const SKELETON_LINE_COUNT = 9;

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
  lines: Array<{ widthPct: number }>;
} {
  let state = hashSeed(seedKey) || 1;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 7;
    state ^= state << 17;
    return (state >>> 0) / 4294967296;
  };
  const titleWidthPct = Math.round((0.42 + 0.3 * next()) * 100);
  const lines: Array<{ widthPct: number }> = [];
  for (let i = 0; i < SKELETON_LINE_COUNT; i += 1) {
    const ratio =
      next() < 0.2 ? 0.3 + 0.3 * next() : 0.72 + 0.28 * next();
    lines.push({ widthPct: Math.round(ratio * 100) });
  }
  return { titleWidthPct, lines };
}

export interface GridDragOverlayOptions {
  readonly dragState: ReadonlySignal<ActiveGridDrag | null>;
  readonly settlingDrag: ReadonlySignal<SettlingGridDrag | null>;
  readonly getLabel: () => string;
  readonly onSettleComplete: () => void;
}

export interface GridDragOverlayHandle {
  destroy(): void;
}

/**
 * Native pointer-driven FLIP drag overlay for grid cards: morphs from the
 * source card rect into a cursor-anchored miniature, tracks 1:1, and
 * reverse-expands on drop/cancel. Owned by the folder body and disposed with it.
 */
export function createGridDragOverlay(
  options: GridDragOverlayOptions,
): GridDragOverlayHandle {
  const overlayStore = new DisposableStore();
  const root = document.createElement("div");
  root.setAttribute("aria-hidden", "true");
  let pickupTimer: ReturnType<typeof setTimeout> | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let pickupRaf: number | null = null;
  let settleRaf: number | null = null;
  let collapsed = false;
  let tracking = false;
  let expanded = false;
  let settleDone = false;
  let destroyed = false;
  let renderedKey = "";

  const clearTimers = () => {
    if (pickupTimer !== null) clearTimeout(pickupTimer);
    pickupTimer = null;
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = null;
    if (pickupRaf !== null) cancelAnimationFrame(pickupRaf);
    pickupRaf = null;
    if (settleRaf !== null) cancelAnimationFrame(settleRaf);
    settleRaf = null;
  };

  const removeRoot = () => {
    root.remove();
    renderedKey = "";
  };

  overlayStore.addEventListener(root, "transitionend", (event) => {
    const transition = event as TransitionEvent;
    if (transition.propertyName !== "transform") return;
    const dragState = options.dragState.peek();
    const settling = options.settlingDrag.peek();
    if (dragState !== null && collapsed && !tracking) {
      tracking = true;
      render();
    } else if (
      dragState === null &&
      settling !== null &&
      expanded &&
      !settleDone
    ) {
      settleDone = true;
      options.onSettleComplete();
    }
  });

  const buildContent = (
    el: HTMLDivElement,
    active: ActiveGridDrag | SettlingGridDrag,
    isPill: boolean,
    label: string,
  ) => {
    const key = `${active.sourcePath}:${isPill}:${active.isFolder}:${label}:${"movingCount" in active ? active.movingCount : 1}`;
    if (renderedKey === key) return;
    renderedKey = key;
    el.replaceChildren();
    if (isPill) {
      const row = document.createElement("div");
      row.className = "flex w-full min-w-0 items-center gap-1.5";
      const icon = createIconSvg(
        active.isFolder ? "folder" : "file-text",
        {
          size: 14,
          className: "shrink-0 text-[var(--sat-text-muted)]",
        },
      );
      if (icon) row.appendChild(icon);
      const text = document.createElement("span");
      text.className =
        "truncate sat-type-micro font-medium text-[var(--sat-text-primary)]";
      text.textContent = label;
      row.appendChild(text);
      const movingCount =
        "movingCount" in active ? active.movingCount : 1;
      if (movingCount > 1) {
        const count = document.createElement("span");
        count.dataset.dragCount = String(movingCount);
        count.className =
          "ml-auto shrink-0 rounded-full bg-[var(--sat-accent-fill)] px-1.5 py-0.5 sat-type-micro tabular-nums text-[var(--sat-text-primary)]";
        count.textContent = String(movingCount);
        row.appendChild(count);
      }
      el.appendChild(row);
      return;
    }
    const skeleton = buildSkeletonSpec(active.sourcePath);
    const wrap = document.createElement("div");
    wrap.className = "flex h-full w-full flex-col";
    const title = document.createElement("span");
    title.className =
      "mb-[10px] block h-1 shrink-0 rounded-[2px] bg-[color-mix(in_oklch,var(--sat-text-primary)_55%,transparent)]";
    title.style.width = `${skeleton.titleWidthPct}%`;
    wrap.appendChild(title);
    const lines = document.createElement("div");
    lines.className = "flex flex-col gap-[5.5px]";
    for (const line of skeleton.lines) {
      const span = document.createElement("span");
      span.className =
        "block h-[3px] shrink-0 rounded-[1.5px] bg-[color-mix(in_oklch,var(--sat-text-primary)_11%,transparent)]";
      span.style.width = `${line.widthPct}%`;
      lines.appendChild(span);
    }
    wrap.appendChild(lines);
    el.appendChild(wrap);
  };

  const render = () => {
    if (destroyed) return;
    const dragState = options.dragState.get();
    const settling = options.settlingDrag.get();
    const active = dragState ?? settling;
    if (!active || typeof document === "undefined") {
      removeRoot();
      return;
    }
    const isSettling = dragState === null && settling !== null;
    if (!root.isConnected) document.body.appendChild(root);
    const isPill = active.isFolder || active.movingCount > 1;
    const miniWidth = isPill ? MINI_PILL_WIDTH : MINI_PAPER_WIDTH;
    const miniHeight = isPill ? MINI_PILL_HEIGHT : MINI_PAPER_HEIGHT;
    const label = options.getLabel();
    buildContent(root, active, isPill, label);
    root.dataset.dragGhost = active.sourcePath;
    root.dataset.dragPhase = isSettling
      ? "settling"
      : collapsed
        ? "active"
        : "pickup";

    let tx = 0;
    let ty = 0;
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
        tx =
          dragState.currentX +
          dragState.magneticX -
          dragState.grabX * miniWidth;
        ty =
          dragState.currentY +
          dragState.magneticY -
          dragState.grabY * miniHeight;
        if (!tracking) transition = `transform ${PICKUP_MS}ms ${FLIP_EASING}`;
      }
    } else if (settling !== null) {
      if (!expanded) {
        tx = settling.fromX - settling.grabX * miniWidth;
        ty = settling.fromY - settling.grabY * miniHeight;
      } else {
        tx =
          settling.targetRect.left +
          settling.targetRect.width / 2 -
          miniWidth / 2;
        ty =
          settling.targetRect.top +
          settling.targetRect.height * 0.56 -
          miniHeight;
        sx = 0.65;
        sy = 0.65;
        transition = `transform ${SETTLE_MS}ms ${FLIP_EASING}, opacity ${SETTLE_MS}ms ease-out`;
      }
    }

    root.className = cn(
      "pointer-events-none fixed left-0 top-0 z-50 flex overflow-hidden border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] shadow-[var(--sat-shadow-lg)]",
      isPill
        ? "items-center gap-2 rounded-full px-3"
        : "flex-col rounded-[10px] px-3 py-3",
    );
    root.style.width = `${miniWidth}px`;
    root.style.height = `${miniHeight}px`;
    root.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${sx}, ${sy})`;
    root.style.transformOrigin = "top left";
    root.style.transition = transition;
    root.style.opacity = isSettling && expanded ? "0" : "1";
    root.style.willChange = "transform, opacity";
  };

  const onDragState = (next: ActiveGridDrag | null) => {
    if (destroyed) return;
    if (next === null) {
      collapsed = false;
      tracking = false;
      if (pickupTimer !== null) clearTimeout(pickupTimer);
      pickupTimer = null;
      if (pickupRaf !== null) cancelAnimationFrame(pickupRaf);
      pickupRaf = null;
      render();
      return;
    }
    if (prefersReducedMotion()) {
      collapsed = true;
      tracking = true;
      render();
      return;
    }
    collapsed = false;
    tracking = false;
    if (pickupRaf !== null) cancelAnimationFrame(pickupRaf);
    pickupRaf = requestAnimationFrame(() => {
      pickupRaf = null;
      collapsed = true;
      render();
    });
    if (pickupTimer !== null) clearTimeout(pickupTimer);
    pickupTimer = setTimeout(() => {
      pickupTimer = null;
      tracking = true;
      render();
    }, PICKUP_MS);
    render();
  };

  const onSettling = (next: SettlingGridDrag | null) => {
    if (destroyed) return;
    if (next === null) {
      expanded = false;
      settleDone = false;
      if (settleRaf !== null) cancelAnimationFrame(settleRaf);
      settleRaf = null;
      if (settleTimer !== null) clearTimeout(settleTimer);
      settleTimer = null;
      render();
      return;
    }
    if (prefersReducedMotion()) {
      options.onSettleComplete();
      return;
    }
    expanded = false;
    settleDone = false;
    if (settleRaf !== null) cancelAnimationFrame(settleRaf);
    settleRaf = requestAnimationFrame(() => {
      settleRaf = null;
      expanded = true;
      render();
    });
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
      settleTimer = null;
      if (!settleDone && !destroyed) {
        settleDone = true;
        options.onSettleComplete();
      }
    }, SETTLE_MS + 60);
    render();
  };

  const offDrag = options.dragState.subscribe(onDragState);
  const offSettling = options.settlingDrag.subscribe(onSettling);
  render();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      offDrag();
      offSettling();
      clearTimers();
      overlayStore.dispose();
      removeRoot();
    },
  };
}
