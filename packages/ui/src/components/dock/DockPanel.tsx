import { cn } from "@workspace/ui/lib/utils";
import React, { useEffect, useRef, useState } from "react";
import { ResizeHandle } from "./ResizeHandle";
import {
  clampDockWidth,
  currentFrameWidth,
  DOCK_COLLAPSE_THRESHOLD_PX,
  DOCK_MIN_WIDTH_PX,
} from "./dockWidth";

export interface DockPanelProps {
  children: React.ReactNode;
  /** Committed width in px — the panel follows the store, presets included. */
  width: number;
  minWidth?: number;
  collapsed?: boolean;
  /** Which edge the panel sits on. Controls resize-handle placement and border. */
  side?: "left" | "right";
  onWidthChange?: (width: number) => void;
  /** Drag or keyboard shrink past the collapse threshold. */
  onCollapseRequest?: () => void;
  className?: string;
}

/** Matches --sat-motion-fast; the settle window for the content pin. */
const SETTLE_MS = 140;

export const DockPanel: React.FC<DockPanelProps> = ({
  children,
  width,
  minWidth = DOCK_MIN_WIDTH_PX,
  collapsed = false,
  side = "left",
  onWidthChange,
  onCollapseRequest,
  className,
}) => {
  const panelRef = useRef<HTMLDivElement>(null);
  const [isResizing, setIsResizing] = useState(false);
  const dragRef = useRef<{ startX: number; startWidth: number; width: number } | null>(
    null,
  );
  // Open animation: keep the content at its committed width for one settle
  // window, so the file tree and strip re-flow once instead of per frame.
  const [settling, setSettling] = useState(false);

  useEffect(() => {
    if (collapsed) return;
    setSettling(true);
    const timer = setTimeout(() => setSettling(false), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [collapsed]);

  const clamped = (next: number) =>
    clampDockWidth(next, currentFrameWidth(), minWidth);

  const beginResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      startX: event.clientX,
      startWidth: width,
      width,
    };
    setIsResizing(true);
  };

  const moveResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const panel = panelRef.current;
    if (!drag || !panel) return;
    const delta =
      side === "right" ? drag.startX - event.clientX : event.clientX - drag.startX;
    const raw = drag.startWidth + delta;
    if (raw < DOCK_COLLAPSE_THRESHOLD_PX) {
      endResize();
      onCollapseRequest?.();
      return;
    }
    const next = clamped(raw);
    drag.width = next;
    panel.style.width = `${next}px`;
  };

  const endResize = () => {
    if (!dragRef.current) {
      setIsResizing(false);
      return;
    }
    dragRef.current = null;
    setIsResizing(false);
  };

  const commitResize = () => {
    const drag = dragRef.current;
    if (!drag) return;
    const next = drag.width;
    dragRef.current = null;
    setIsResizing(false);
    onWidthChange?.(Math.round(next));
  };

  const stepWidth = (delta: number) => {
    const next = width + delta;
    if (next < DOCK_COLLAPSE_THRESHOLD_PX) {
      onCollapseRequest?.();
      return;
    }
    onWidthChange?.(Math.round(clamped(next)));
  };

  useEffect(() => {
    if (!isResizing) return;
    const previousCursor = document.body.style.cursor;
    document.body.style.cursor = "col-resize";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      setIsResizing(false);
      if (panelRef.current) panelRef.current.style.width = `${drag.startWidth}px`;
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.cursor = previousCursor;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isResizing]);

  // The content keeps its committed width while the panel is collapsed or
  // settling open; the panel clips it, so only the container animates.
  const pinContent = collapsed || settling;
  const renderedWidth = isResizing ? (dragRef.current?.width ?? width) : width;

  return (
    <div
      ref={panelRef}
      data-dock-panel={side}
      style={{
        width: collapsed ? 0 : `${renderedWidth}px`,
        visibility: collapsed ? "hidden" : "visible",
        pointerEvents: collapsed ? "none" : "auto",
        contain: "layout paint",
        overflow: "hidden",
        // Width-only, like Obsidian's sidedock animation. Fading a dense
        // header while its width animates makes Chromium blend the old and
        // new backing stores, which reads as doubled icons.
        transitionProperty: "width, visibility",
        transitionDuration: "var(--sat-motion-fast), 0ms",
        transitionDelay: collapsed ? "0ms, 140ms" : "0ms, 0ms",
        transitionTimingFunction: "var(--sat-motion-swing)",
        ...(isResizing ? { transition: "none" } : null),
      }}
      className={cn(
        "relative flex shrink-0 flex-col h-full min-h-0 bg-[var(--sat-surface-2)]",
        side === "right"
          ? "border-l border-[var(--sat-layout-divider,var(--sat-layout-border))]"
          : "border-r border-[var(--sat-layout-divider,var(--sat-layout-border))]",
        className,
      )}
    >
      <div
        className="flex min-h-0 flex-1 flex-col"
        style={pinContent ? { minWidth: `${width}px` } : undefined}
      >
        {children}
      </div>
      {!collapsed && (
        <ResizeHandle
          side={side}
          isResizing={isResizing}
          onPointerDown={beginResize}
          onPointerMove={moveResize}
          onPointerUp={commitResize}
          onPointerCancel={commitResize}
          onResizeStep={stepWidth}
        />
      )}
    </div>
  );
};
