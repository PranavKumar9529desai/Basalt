import type { FC, Ref } from "react";
import { cn } from "@workspace/ui/lib/utils";

export interface ResizeHandleProps {
  /** Which edge the panel sits on — the handle hugs the child-facing edge. */
  side?: "left" | "right";
  /** Painted accent state while a sash drag is active. */
  active?: boolean;
  /** Attached by the shared sash interaction, which owns key and role semantics. */
  ref?: Ref<HTMLDivElement>;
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
  active = false,
  ref,
}) => {
  return (
    <div
      ref={ref}
      data-dock-sash={side}
      className={cn(
        "group absolute top-0 bottom-0 z-10 w-1 cursor-col-resize touch-none outline-hidden",
        side === "right" ? "left-0" : "right-0",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-0 bottom-0 left-1/2 -translate-x-1/2 transition-[width,background-color] duration-[var(--sat-motion-fast)]",
          active
            ? "w-[3px] bg-[var(--sat-accent-primary)]"
            : "w-px bg-transparent group-hover:w-[3px] group-hover:bg-[var(--sat-accent-primary)] group-focus-visible:w-[3px] group-focus-visible:bg-[var(--sat-accent-primary)]",
        )}
      />
    </div>
  );
};
