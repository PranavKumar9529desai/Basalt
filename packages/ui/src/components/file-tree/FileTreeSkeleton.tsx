import { cn } from "@workspace/ui/lib/utils";

export interface FileTreeSkeletonProps {
  className?: string;
  rowCount?: number;
  /** Accessible loading message; defaults to the file-tree wording. */
  label?: string;
}

const DEFAULT_WIDTHS = [65, 80, 50, 75, 60, 45, 70, 55];

export function FileTreeSkeleton({
  className,
  rowCount = 8,
  label = "Loading files…",
}: FileTreeSkeletonProps) {
  return (
    <div
      className={cn("flex flex-col gap-0.5 p-1.5 select-none", className)}
      aria-busy="true"
      aria-label={label}
      data-testid="file-tree-skeleton"
    >
      {Array.from({ length: rowCount }).map((_, i) => {
        const indent = (i % 3) * 16;
        const width = DEFAULT_WIDTHS[i % DEFAULT_WIDTHS.length];
        return (
          <div
            key={i}
            className="flex h-6 items-center gap-2 rounded px-1.5"
            style={{ paddingLeft: `${indent + 6}px` }}
          >
            <div className="h-3.5 w-3.5 shrink-0 rounded bg-[var(--sat-surface-3)]/60 animate-pulse" />
            <div
              className="h-3 rounded bg-[var(--sat-surface-3)]/60 animate-pulse"
              style={{ width: `${width}%` }}
            />
          </div>
        );
      })}
    </div>
  );
}
