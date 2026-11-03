import { Button } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";
import type { CSSProperties, HTMLAttributes } from "react";

export interface WindowControlsProps extends HTMLAttributes<HTMLDivElement> {
  isMaximized?: boolean;
  onMinimize?: () => void;
  onMaximize?: () => void;
  onClose?: () => void;
}

const noDragStyle = {
  WebkitAppRegion: "no-drag",
} as unknown as CSSProperties;

/**
 * Window caption buttons (Minimize, Maximize / Restore, Close).
 *
 * Conforms to ADR-002: dumb, presentational component in packages/ui.
 * Zero host imports; event callbacks are passed from the owning shell container.
 * Buttons explicitly set `-webkit-app-region: no-drag` so window dragging
 * never swallows click events.
 */
export function WindowControls({
  isMaximized = false,
  onMinimize,
  onMaximize,
  onClose,
  className,
  ...props
}: WindowControlsProps) {
  return (
    <div
      aria-label="Window management"
      className={cn("flex h-full items-center select-none", className)}
      {...props}
    >
      <Button
        type="button"
        variant="ghost"
        tabIndex={-1}
        aria-label="Minimize"
        data-app-region="no-drag"
        style={noDragStyle}
        onClick={onMinimize}
        className="flex h-full w-[var(--sat-chrome-caption-button-width)] rounded-none items-center justify-center text-[var(--sat-text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--sat-text-primary)_7%,transparent)] hover:text-[var(--sat-text-primary)] active:bg-[var(--sat-surface-3)]/80"
      >
        <svg
          aria-hidden="true"
          className="size-2.5"
          style={{ height: 1 }}
          width="10"
          height="1"
          viewBox="0 0 10 1"
        >
          <path fill="currentColor" d="M0 0h10v1H0z" />
        </svg>
      </Button>

      <Button
        type="button"
        variant="ghost"
        tabIndex={-1}
        aria-label={isMaximized ? "Restore" : "Maximize"}
        data-app-region="no-drag"
        style={noDragStyle}
        onClick={onMaximize}
        className="flex h-full w-[var(--sat-chrome-caption-button-width)] rounded-none items-center justify-center text-[var(--sat-text-muted)] transition-colors hover:bg-[color-mix(in_srgb,var(--sat-text-primary)_7%,transparent)] hover:text-[var(--sat-text-primary)] active:bg-[var(--sat-surface-3)]/80"
      >
        {isMaximized ? (
          <svg aria-hidden="true" className="size-2.5" width="10" height="10" viewBox="0 0 10 10">
            <path
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              d="M2.5 0.5h7v7h-7z M0.5 2.5h7v7h-7z"
            />
          </svg>
        ) : (
          <svg aria-hidden="true" className="size-2.5" width="10" height="10" viewBox="0 0 10 10">
            <path
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              d="M0.5 0.5h9v9h-9z"
            />
          </svg>
        )}
      </Button>

      <Button
        type="button"
        variant="ghost"
        tabIndex={-1}
        aria-label="Close"
        data-app-region="no-drag"
        style={noDragStyle}
        onClick={onClose}
        className="flex h-full w-[var(--sat-chrome-caption-button-width)] rounded-none items-center justify-center text-[var(--sat-text-muted)] transition-colors hover:bg-[var(--sat-state-danger)] hover:text-[var(--sat-text-inverse)] active:bg-[var(--sat-state-danger)] active:text-[var(--sat-text-inverse)]"
      >
        <svg aria-hidden="true" className="size-2.5" width="10" height="10" viewBox="0 0 10 10">
          <path
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
            d="M0.5 0.5l9 9M9.5 0.5l-9 9"
          />
        </svg>
      </Button>
    </div>
  );
}
