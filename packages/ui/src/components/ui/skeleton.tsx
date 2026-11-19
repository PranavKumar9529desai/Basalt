import type { HTMLAttributes } from "react";

import { cn } from "@workspace/ui/lib/utils";

/** Loading placeholder block. Neutral surface, no text. */
export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden
      className={cn(
        "animate-pulse rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-3)]",
        className,
      )}
      {...props}
    />
  );
}
