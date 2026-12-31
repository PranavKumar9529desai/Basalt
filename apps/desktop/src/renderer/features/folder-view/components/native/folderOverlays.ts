import { createIconSvg } from "@workspace/icons";
import { cn } from "@workspace/ui/lib/utils";
import { prefersReducedMotion } from "../../lib/prefersReducedMotion";
import { DisposableStore, type ReadonlySignal } from "@workspace/utils/pure";
import type { ActiveGridDrag, SettlingGridDrag } from "../../lib/gridDrag";
import {
  GRID_DRAG_PICKUP_MS,
  GRID_DRAG_SETTLE_MS,
  resolveGridDragOverlayFrame,
} from "../../lib/gridDragOverlay";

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
  let activeDragSessionId: number | null = null;
  let activeSettleSessionId: number | null = null;

  const clearPickupTimers = () => {
    if (pickupTimer !== null) clearTimeout(pickupTimer);
    pickupTimer = null;
    if (pickupRaf !== null) cancelAnimationFrame(pickupRaf);
    pickupRaf = null;
  };

  const clearSettleTimers = () => {
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = null;
    if (settleRaf !== null) cancelAnimationFrame(settleRaf);
    settleRaf = null;
  };

  const clearTimers = () => {
    clearPickupTimers();
    clearSettleTimers();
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
    if (
      dragState !== null &&
      dragState.sessionId === activeDragSessionId &&
      collapsed &&
      !tracking
    ) {
      tracking = true;
      render();
    } else if (
      dragState === null &&
      settling !== null &&
      settling.sessionId === activeSettleSessionId &&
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
    const frame = resolveGridDragOverlayFrame(dragState, settling, {
      collapsed,
      tracking,
      expanded,
    });
    if (!frame || !active || typeof document === "undefined") {
      removeRoot();
      return;
    }
    if (!root.isConnected) document.body.appendChild(root);
    const label = options.getLabel();
    buildContent(root, active, frame.isPill, label);
    root.dataset.dragGhost = active.sourcePath;
    root.dataset.dragPhase = frame.phase;
    root.className = cn(
      "pointer-events-none fixed left-0 top-0 z-50 flex overflow-hidden border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] shadow-[var(--sat-shadow-lg)]",
      frame.isPill
        ? "items-center gap-2 rounded-full px-3"
        : "flex-col rounded-[10px] px-3 py-3",
    );
    root.style.width = `${frame.width}px`;
    root.style.height = `${frame.height}px`;
    root.style.transform = frame.transform;
    root.style.transformOrigin = "top left";
    root.style.transition = frame.transition;
    root.style.opacity = String(frame.opacity);
    root.style.willChange = "transform, opacity";
  };

  const onDragState = (next: ActiveGridDrag | null) => {
    if (destroyed) return;
    if (next === null) {
      activeDragSessionId = null;
      collapsed = false;
      tracking = false;
      clearPickupTimers();
      render();
      return;
    }
    if (next.sessionId === activeDragSessionId) {
      render();
      return;
    }
    activeDragSessionId = next.sessionId;
    clearPickupTimers();
    if (prefersReducedMotion()) {
      collapsed = true;
      tracking = true;
      render();
      return;
    }
    collapsed = false;
    tracking = false;
    pickupRaf = requestAnimationFrame(() => {
      pickupRaf = null;
      if (destroyed || activeDragSessionId !== next.sessionId) return;
      collapsed = true;
      render();
    });
    pickupTimer = setTimeout(() => {
      pickupTimer = null;
      if (destroyed || activeDragSessionId !== next.sessionId) return;
      tracking = true;
      render();
    }, GRID_DRAG_PICKUP_MS);
    render();
  };

  const onSettling = (next: SettlingGridDrag | null) => {
    if (destroyed) return;
    if (next === null) {
      activeSettleSessionId = null;
      expanded = false;
      settleDone = false;
      clearSettleTimers();
      render();
      return;
    }
    if (next.sessionId === activeSettleSessionId) {
      render();
      return;
    }
    activeSettleSessionId = next.sessionId;
    clearSettleTimers();
    if (prefersReducedMotion()) {
      options.onSettleComplete();
      return;
    }
    expanded = false;
    settleDone = false;
    settleRaf = requestAnimationFrame(() => {
      settleRaf = null;
      if (destroyed || activeSettleSessionId !== next.sessionId) return;
      expanded = true;
      render();
    });
    settleTimer = setTimeout(() => {
      settleTimer = null;
      if (
        !settleDone &&
        !destroyed &&
        activeSettleSessionId === next.sessionId
      ) {
        settleDone = true;
        options.onSettleComplete();
      }
    }, GRID_DRAG_SETTLE_MS + 60);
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
