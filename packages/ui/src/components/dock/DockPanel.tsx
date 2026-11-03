import { cn } from "@workspace/ui/lib/utils";
import React, { useEffect, useRef, useState } from "react";
import { ResizeHandle } from "./ResizeHandle";

export interface DockPanelProps {
  children: React.ReactNode;
  defaultWidth?: number;
  minWidth?: number;
  maxWidth?: number;
  collapsed?: boolean;
  /** Which edge the panel sits on. Controls resize-handle placement and border. */
  side?: "left" | "right";
  onWidthChange?: (width: number) => void;
  className?: string;
}

export const DockPanel: React.FC<DockPanelProps> = ({
  children,
  defaultWidth = 240,
  minWidth = 160,
  maxWidth,
  collapsed = false,
  side = "left",
  onWidthChange,
  className,
}) => {
  const [width, setWidth] = useState(defaultWidth);
  const [isResizing, setIsResizing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const lastClampedRef = useRef(defaultWidth);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isResizing) return;

      if (panelRef.current) {
        const panelRect = panelRef.current.getBoundingClientRect();
        const newWidth =
          side === "right"
            ? panelRect.right - e.clientX
            : e.clientX - panelRect.left;

        // Use provided maxWidth or dynamically calculate minimum 300px space for the editor
        const computedMaxWidth =
          maxWidth ?? Math.max(minWidth, window.innerWidth - 300);
        const clamped = Math.max(
          minWidth,
          Math.min(newWidth, computedMaxWidth),
        );
        lastClampedRef.current = clamped;
        panelRef.current.style.width = `${clamped}px`;
      }
    };

    const handleMouseUp = () => {
      if (isResizing) {
        setIsResizing(false);
        setWidth(lastClampedRef.current);
        onWidthChange?.(lastClampedRef.current);
      }
    };
    if (isResizing) {
      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
    }

    return () => {
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "";
    };
  }, [isResizing, minWidth, maxWidth, onWidthChange, side]);

  // Collapse slides width → 0 and fades instead of unmounting (ADR-043
  // parity: Obsidian keeps the sidebar mounted, so re-expand is instant).
  // The grid's auto column follows the animating width, so the pane grows
  // and shrinks with it. visibility flips hidden only after the slide
  // finishes (a11y/tab order) and back instantly on expand.
  const collapseStyle: React.CSSProperties = collapsed
    ? {
        width: 0,
        opacity: 0,
        visibility: "hidden",
        pointerEvents: "none",
        transitionProperty: "width, opacity, visibility",
        transitionDuration:
          "var(--sat-motion-moderate), var(--sat-motion-moderate), 0ms",
        transitionDelay: "0ms, 0ms, 200ms",
        transitionTimingFunction: "var(--sat-motion-ease-smooth)",
      }
    : {
        // While dragging, render the live clamp instead of the committed state:
        // a parent re-render would otherwise re-apply a stale width and snap the
        // panel back under the cursor.
        width: `${isResizing ? lastClampedRef.current : width}px`,
        visibility: "visible",
        // No transition while the user drags the handle — live tracking.
        ...(isResizing
          ? { transition: "none" }
          : {
              transitionProperty: "width, opacity",
              transitionDuration: "var(--sat-motion-moderate)",
              transitionTimingFunction: "var(--sat-motion-ease-smooth)",
            }),
      };

  return (
    <div
      ref={panelRef}
      style={collapseStyle}
      className={cn(
        // No `group` here: it would leak into every descendant hover rule. The
        // resize handle owns its own group so only its 4px hit area lights the
        // divider — an ambient group lit it from anywhere in the panel.
        "relative flex flex-col shrink-0 h-full min-h-0 overflow-hidden bg-[var(--sat-surface-2)]",
        side === "right"
          ? "border-l border-[var(--sat-layout-divider,var(--sat-layout-border))]"
          : "border-r border-[var(--sat-layout-divider,var(--sat-layout-border))]",
        className,
      )}
    >
      {children}
      {!collapsed && (
        <ResizeHandle
          side={side}
          isResizing={isResizing}
          onMouseDown={(e: React.MouseEvent) => {
            e.preventDefault();
            setIsResizing(true);
          }}
        />
      )}
    </div>
  );
};
