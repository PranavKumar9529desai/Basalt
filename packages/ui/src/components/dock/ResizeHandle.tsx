import { cn } from "@workspace/ui/lib/utils";
import type { FC, MouseEvent } from "react";

export interface ResizeHandleProps {
  onMouseDown: (e: MouseEvent) => void;
  isResizing?: boolean;
  /** Which edge the panel sits on — the handle hugs the child-facing edge. */
  side?: "left" | "right";
}

/**
 * Seam resize handle.
 *
 * Obsidian's divider is a 1px line that grows to 3px in the accent colour on
 * hover (`--divider-width: 1px`, `--divider-width-hover: 3px`,
 * `--divider-color-hover: --interactive-accent`). The hit area stays 4px wide;
 * the visible line is a centered 1px → 3px span so growing it never shifts
 * layout.
 */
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
        // Sole owner of the hover: the panel root no longer carries `group`, so
        // this 4px hit area is the only thing that can light the divider.
        "group absolute top-0 bottom-0 z-10 w-1 cursor-col-resize pointer-events-auto",
        // Hit zone lives INSIDE the panel: overflow-hidden clips anything
        // straddling the edge, which made the old -2px handle un-hittable.
        side === "right" ? "left-0" : "right-0",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-0 bottom-0 left-1/2 -translate-x-1/2 transition-[width,background-color] duration-[var(--sat-motion-fast)]",
          isResizing
            ? "w-[3px] bg-[var(--sat-accent-primary)]"
            : "w-px bg-transparent group-hover:w-[3px] group-hover:bg-[var(--sat-accent-primary)]",
        )}
      />
    </div>
  );
};
