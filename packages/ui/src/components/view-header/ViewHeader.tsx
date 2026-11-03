import type { HTMLAttributes, ReactNode } from "react";

import { cn } from "../../lib/utils";

export interface ViewHeaderProps
  extends Omit<HTMLAttributes<HTMLDivElement>, "title"> {
  /** Back/forward and similar navigation controls. */
  navigation?: ReactNode;
  /** Centered/leading title surface. */
  title?: ReactNode;
  /** Right-aligned actions (Obsidian's `.view-actions`). */
  actions?: ReactNode;
}

/**
 * The 40px view header row every pane and side-dock view shares.
 *
 * Recovered Obsidian `.view-header`: `height: var(--header-height)`,
 * `padding: 0 var(--size-4-3)`, `gap: var(--size-4-2)`, transparent bottom
 * border, file-header background. Rendering it from one primitive is what
 * keeps pane headers and dock headers from growing different heights.
 */
export function ViewHeader({
  navigation,
  title,
  actions,
  children,
  className,
  ...props
}: ViewHeaderProps) {
  return (
    <div
      className={cn(
        "view-header relative flex h-[var(--sat-chrome-header-height)] shrink-0 items-center gap-2 border-b border-transparent bg-[var(--sat-editor-background)] px-3 text-[var(--sat-text-primary)]",
        className,
      )}
      {...props}
    >
      {navigation ? (
        <div className="flex shrink-0 items-center gap-1">{navigation}</div>
      ) : null}
      {title}
      {actions ? (
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {actions}
        </div>
      ) : null}
      {children}
    </div>
  );
}
