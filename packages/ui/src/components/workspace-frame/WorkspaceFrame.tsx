import type { ReactNode } from "react";

import { cn } from "../../lib/utils";

export interface WorkspaceFrameProps {
  /** Far-left 44px rail; it paints its own 40px band cell. */
  ribbon: ReactNode;
  /** Left side dock column. */
  leftDock: ReactNode;
  /** Root split: panes, tabs, editors. */
  panes: ReactNode;
  /** Right side dock column. */
  rightDock: ReactNode;
  /** Window caption buttons, drawn by the fixed titlebar overlay. */
  captions?: ReactNode;
  /** Full-width status row under the frame (the status bar is fixed). */
  statusBar?: ReactNode;
  /** Extra shell surfaces (overlays, drag ghosts) rendered above the frame. */
  children?: ReactNode;
  className?: string;
}

/**
 * The window is one flex row of regions: ribbon | left dock | root | right
 * dock. Each region spans the full height and owns its own header cell, so
 * chrome (tab strip, dock strip, dock toggle, caption inset) lives inside the
 * region that shows it. Only the titlebar captions and the status bar are
 * window overlays, matching the rendered workspace tree (rationale: ADR-043).
 * The drag gutter sits above the band row, so tabs and their trailing controls
 * keep the same alignment as a zero-gutter window.
 */
export function WorkspaceFrame({
  ribbon,
  leftDock,
  panes,
  rightDock,
  captions,
  statusBar,
  children,
  className,
}: WorkspaceFrameProps) {
  return (
    <div
      data-basalt-workspace-frame=""
      className={cn("relative flex w-full min-w-0 flex-1 min-h-0 flex-col overflow-hidden", className)}
    >
      {captions ? (
        <div className="absolute top-[var(--sat-chrome-top-gutter)] right-0 z-30 flex h-[var(--sat-chrome-header-height)] items-center pointer-events-auto">
          {captions}
        </div>
      ) : null}

      <div
        aria-hidden="true"
        className="basalt-drag-region h-[var(--sat-chrome-top-gutter)] w-full shrink-0 bg-[var(--sat-surface-2)]"
      />

      <div className="flex flex-1 min-h-0 min-w-0">
        <div className="flex h-full shrink-0">{ribbon}</div>
        <div className="flex h-full min-w-0 shrink-0">{leftDock}</div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">{panes}</div>
        <div className="flex h-full min-w-0 shrink-0">{rightDock}</div>
      </div>

      {children}
      {statusBar}
    </div>
  );
}
