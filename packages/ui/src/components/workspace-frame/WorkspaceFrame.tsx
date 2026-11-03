import type { ReactNode } from "react";

import { cn } from "../../lib/utils";
import { HeaderBandRule } from "../header-band";

export interface WorkspaceFrameProps {
  /** Far-left 44px rail. */
  ribbon: ReactNode;
  /** Left side dock column. */
  leftDock: ReactNode;
  /** Root split: panes, tabs, editors. */
  panes: ReactNode;
  /** Right side dock column. */
  rightDock: ReactNode;
  /** Window caption buttons; rendered in the band overlay. */
  captions?: ReactNode;
  /**
   * Window-owned control docked at the band's trailing edge, left of the
   * captions (the dock toggle). Rendered exactly once here — panes must never
   * mount it, which is why it is a frame slot and not a tab-strip slot.
   */
  bandTrailing?: ReactNode;
  /** Full-width status row under the grid. */
  statusBar?: ReactNode;
  /** Extra shell surfaces (overlays, drag ghosts) rendered above the grid. */
  children?: ReactNode;
  className?: string;
}

/**
 * The one owner of workspace geometry.
 *
 * Recovered Obsidian model (`subsystems/workspace-tree`): a window is
 * ribbon | left split | root split | right split, every region carrying a
 * 40px `--header-height` band on top, with the caption gutter reserved in the
 * band. This primitive encodes that: four region columns, one band row, a
 * single hairline, and the caption overlay. Regions must not re-declare the
 * band, the hairline, or the gutter — that is exactly how the dock/header
 * drift happened before.
 */
export function WorkspaceFrame({
  ribbon,
  leftDock,
  panes,
  rightDock,
  captions,
  bandTrailing,
  statusBar,
  children,
  className,
}: WorkspaceFrameProps) {
  return (
    <div className={cn("relative flex flex-1 min-h-0 flex-col", className)}>
      {captions || bandTrailing ? (
        <div className="absolute top-0 right-0 z-30 flex h-[var(--sat-chrome-header-height)] items-center gap-2 pr-1 pointer-events-auto">
          {bandTrailing}
          {captions}
        </div>
      ) : null}

      <div className="grid flex-1 min-h-0 grid-cols-[auto_auto_minmax(0,1fr)_auto] grid-rows-[var(--sat-chrome-header-height)_1fr]">
        <div className="col-start-1 row-span-full">{ribbon}</div>
        <div className="col-start-2 row-span-full min-w-0">{leftDock}</div>
        <div className="col-start-3 row-span-full flex min-h-0 min-w-0 flex-col">
          {panes}
        </div>
        <div className="col-start-4 row-span-full min-w-0">{rightDock}</div>

        {/* Single hairline for every band cell: ribbon included (Obsidian paints
            its own 44x40 cell, which is why its toggle reads as chrome). */}
        <HeaderBandRule className="sat-header-band basalt-drag-region col-start-1 col-end-5 row-start-1 self-end" />
      </div>

      {/* Ribbon seam. Obsidian's ribbon paints a 44x40 band cell over its
          border, so the divider starts below the band instead of running into
          the window edge. Owned here so no region draws its own vertical rule. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute z-[1] w-px bg-[var(--sat-layout-divider,var(--sat-layout-border))]"
        style={{
          left: "calc(var(--sat-chrome-ribbon-width) - 1px)",
          top: "var(--sat-chrome-header-height)",
          bottom: 0,
        }}
      />

      {children}
      {statusBar}
    </div>
  );
}
