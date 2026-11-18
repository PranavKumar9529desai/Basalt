import { cn } from "../../lib/utils";
import { Button } from "../ui/button";

export interface RecoveryToastProps {
  /** Name of the note that was restored. */
  fileName: string;
  onOpen: () => void;
  onDismiss: () => void;
  className?: string;
}

/**
 * Non-blocking confirmation after a restore: names the note and offers one
 * action, Open. Dismissal (timer) belongs to the caller.
 */
export function RecoveryToast({
  fileName,
  onOpen,
  onDismiss,
  className,
}: RecoveryToastProps) {
  return (
    <output
      aria-live="polite"
      className={cn(
        "fixed top-4 right-4 z-50 pointer-events-auto block select-none",
        "w-80 max-w-[calc(100vw-2rem)] rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-3 shadow-xl",
        "animate-in fade-in slide-in-from-top-2 duration-300",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <span className="truncate sat-type-compact font-semibold text-[var(--sat-text-primary)]">
            {fileName} restored
          </span>
          <span className="mt-0.5 sat-type-label leading-tight text-[var(--sat-text-muted)]">
            It is back in its original location.
          </span>
        </div>
        <Button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          variant="sat-ghost"
          size="icon-xs"
          className="shrink-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </Button>
      </div>
      <div className="mt-2 flex justify-end">
        <Button variant="sat-primary" size="sm" onClick={onOpen}>
          Open
        </Button>
      </div>
    </output>
  );
}
