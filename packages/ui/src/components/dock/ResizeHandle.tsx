import { cn } from "@workspace/ui/lib/utils";
import type { FC, MouseEvent } from "react";

export interface ResizeHandleProps {
  onMouseDown: (e: MouseEvent) => void;
  isResizing?: boolean;
  /** Which edge the panel sits on — the handle hugs the child-facing edge. */
  side?: "left" | "right";
}

export const ResizeHandle: FC<ResizeHandleProps> = ({
  onMouseDown,
  isResizing = false,
  side = "left",
}) => {
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Resize handle is strictly a visual/mouse interaction overlay.
    <div
      onMouseDown={onMouseDown}
      className={cn(
        "absolute top-0 bottom-0 w-1 cursor-col-resize z-10 pointer-events-auto transition-colors duration-[var(--sat-motion-fast)]",
        // Hit zone lives INSIDE the panel: overflow-hidden clips anything
        // straddling the edge, which made the old -2px handle un-hittable.
        side === "right" ? "left-0" : "right-0",
        isResizing
          ? "bg-[var(--sat-accent-primary)]"
          : "bg-transparent hover:bg-[var(--sat-accent-primary)]",
      )}
    />
  );
};
