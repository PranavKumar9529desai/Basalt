import { cn } from "@workspace/ui/lib/utils";
import type { FC, KeyboardEvent, PointerEvent } from "react";

/* eslint-disable jsx-a11y/prefer-tag-over-role -- the sash needs a child line plus focus and pointer handlers; <hr> carries neither */

export interface ResizeHandleProps {
  /** Which edge the panel sits on — the handle hugs the child-facing edge. */
  side?: "left" | "right";
  isResizing?: boolean;
  onPointerDown: (e: PointerEvent<HTMLDivElement>) => void;
  onPointerMove?: (e: PointerEvent<HTMLDivElement>) => void;
  onPointerUp?: () => void;
  onPointerCancel?: () => void;
  /** Keyboard resize in width px (+ widens). */
  onResizeStep?: (delta: number) => void;
}

/**
 * Seam resize handle.
 *
 * Obsidian's divider is a 1px line that grows to 3px in the accent colour on
 * hover (`--divider-width: 1px`, `--divider-width-hover: 3px`,
 * `--divider-color-hover: --interactive-accent`). The hit area stays 4px wide;
 * the visible line is a centered 1px → 3px pseudo-element so growing it never
 * shifts layout.
 */
export const ResizeHandle: FC<ResizeHandleProps> = ({
  side = "left",
  isResizing = false,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onResizeStep,
}) => {
  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onResizeStep) return;
    const grow = side === "right" ? "ArrowLeft" : "ArrowRight";
    const shrink = side === "right" ? "ArrowRight" : "ArrowLeft";
    const step = event.shiftKey ? 50 : 10;
    if (event.key === grow) {
      event.preventDefault();
      onResizeStep(step);
    } else if (event.key === shrink) {
      event.preventDefault();
      onResizeStep(-step);
    }
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onKeyDown={handleKeyDown}
      className={cn(
        // Sole owner of the hover: the panel root no longer carries `group`, so
        // this 4px hit area is the only thing that can light the divider.
        "group absolute top-0 bottom-0 z-10 w-1 cursor-col-resize touch-none outline-hidden",
        side === "right" ? "left-0" : "right-0",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-0 bottom-0 left-1/2 -translate-x-1/2 transition-[width,background-color] duration-[var(--sat-motion-fast)]",
          isResizing
            ? "w-[3px] bg-[var(--sat-accent-primary)]"
            : "w-px bg-transparent group-hover:w-[3px] group-hover:bg-[var(--sat-accent-primary)] group-focus-visible:w-[3px] group-focus-visible:bg-[var(--sat-accent-primary)]",
        )}
      />
    </div>
  );
};
