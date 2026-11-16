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
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
          <rect fill="currentColor" width="10" height="1" x="1" y="6" />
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
          <svg
            aria-hidden="true"
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="none"
          >
            <path d="M1.5 3.5H8.5V10.5H1.5V3.5Z" stroke="currentColor" />
            <path
              d="M4 2H10V8H9V9H11V1H3V3H4V2Z"
              fill="currentColor"
            />
          </svg>
        ) : (
          <svg
            aria-hidden="true"
            width="12"
            height="12"
            viewBox="0 0 12 12"
          >
            <rect
              width="9"
              height="9"
              x="1.5"
              y="1.5"
              fill="none"
              stroke="currentColor"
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
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M10.052 10.968 1.03 1.93l.849-.848 9.023 9.037-.849.848Z"
          />
          <path
            fill="currentColor"
            fillRule="evenodd"
            d="M1.023 10.112 10.06 1.09l.848.85-9.037 9.023-.848-.85Z"
          />
        </svg>
      </Button>
    </div>
  );
}
