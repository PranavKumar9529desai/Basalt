import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "../../lib/utils";

export interface NavHeaderProps extends HTMLAttributes<HTMLDivElement> {
  children?: ReactNode;
}

/**
 * Action row at the top of a side-dock nav view (Files, Search, Tags …).
 *
 * Padding-only: no fixed height, no background, no border, so the row floats on
 * the dock's own surface instead of reading as a second chrome band. Panes and
 * right-dock leaves use {@link ViewHeader}; side-dock views use this.
 */
export function NavHeader({ children, className, ...props }: NavHeaderProps) {
  return (
    <div
      data-slot="nav-header"
      className={cn(
        "flex flex-wrap items-center justify-center gap-0.5 p-2",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
