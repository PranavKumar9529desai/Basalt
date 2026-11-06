import type { ReactNode } from "react";

import { cn } from "../../lib/utils";

export interface EmptyStateProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

/**
 * Centered empty state — recovered `.empty-state-container`:
 * max-width 90%, margin 20px, centered text with balanced wrapping, title at
 * heading weight, description muted.
 */
export function EmptyState({
  icon,
  title,
  description,
  actions,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center",
        className,
      )}
    >
      <div className="flex max-w-[90%] flex-col items-center gap-2 text-balance">
        {icon ? (
          <div className="mb-2 text-[var(--sat-text-faint)]">{icon}</div>
        ) : null}
        <h2 className="text-[var(--sat-type-display)] font-semibold leading-tight text-[var(--sat-text-primary)]">
          {title}
        </h2>
        {description ? (
          <p className="max-w-sm text-[var(--sat-type-lg)] leading-relaxed text-[var(--sat-text-muted)]">
            {description}
          </p>
        ) : null}
        {actions ? <div className="mt-2 flex items-center gap-2">{actions}</div> : null}
      </div>
    </div>
  );
}
