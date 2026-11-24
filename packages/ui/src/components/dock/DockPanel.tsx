import { cn } from "@workspace/ui/lib/utils";
import React, { useEffect, useState } from "react";
import { ResizeHandle } from "./ResizeHandle";
import {
  clampDockWidth,
  currentFrameWidth,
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
  className?: string;
  /** Lets the sash adapter mutate inline width during a frame-coalesced drag. */
  panelRef?: React.Ref<HTMLDivElement>;
  /** Handle the shared sash interaction attaches to. */
  sashRef?: React.Ref<HTMLDivElement>;
  /** Keeps the width transition off while a drag is in flight. */
  isResizing?: boolean;
}

/** Matches --sat-motion-fast; the settle window for the content pin. */
const SETTLE_MS = 140;

export const DockPanel: React.FC<DockPanelProps> = ({
  children,
  width,
  minWidth = DOCK_MIN_WIDTH_PX,
  collapsed = false,
  side = "left",
  className,
  panelRef,
  sashRef,
  isResizing = false,
}) => {
  // Open animation: keep the content at its committed width for one settle
  // window, so the file tree and strip re-flow once instead of per frame.
  const [settling, setSettling] = useState(false);

  useEffect(() => {
    if (collapsed) return;
    setSettling(true);
    const timer = setTimeout(() => setSettling(false), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [collapsed]);

  // A saved preference can exceed the current frame; show the clamped width
  // while keeping the stored value intact for when the window grows again.
  const shownWidth = clampDockWidth(width, currentFrameWidth(), minWidth);

  // The content keeps its clamped width while the panel is collapsed or
  // settling open; the panel clips it, so only the container animates.
  const pinContent = collapsed || settling;

  return (
    <div
      ref={panelRef}
      data-dock-panel={side}
      style={{
        width: collapsed ? 0 : `${shownWidth}px`,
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
        style={pinContent ? { minWidth: `${shownWidth}px` } : undefined}
      >
        {children}
      </div>
      {!collapsed && <ResizeHandle ref={sashRef} side={side} active={isResizing} />}
    </div>
  );
};
