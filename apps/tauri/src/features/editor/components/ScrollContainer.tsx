import type { ReactNode } from "react";

/**
 * Thin-scroll wrapper around the editor that owns the editor's scrollbar
 * theming (thin, sat-divider colored) and the flex layout. Kept as its own
 * element so the CM view always renders inside a `min-h-0` flex child —
 * without it the editor's auto-expanding content would blow the grid.
 */
export function ScrollContainer({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1">
      <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto basalt-slim-scroll">
        {children}
      </div>
    </div>
  );
}
