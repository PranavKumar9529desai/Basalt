import { Icon } from "@workspace/ui/components/icons";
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
 * Conforms to ADR-001: dumb, presentational component in packages/ui.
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
        className="flex h-full w-[var(--sat-chrome-caption-button-width)] rounded-none items-center justify-center text-[var(--sat-text-muted)] transition-colors hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)] hover:text-[var(--sat-text-primary)] active:bg-[var(--sat-surface-3)]/80"
      >
        <Icon name="minus" size={12} aria-hidden />
      </Button>

      <Button
        type="button"
        variant="ghost"
        tabIndex={-1}
        aria-label={isMaximized ? "Restore" : "Maximize"}
        data-app-region="no-drag"
        style={noDragStyle}
        onClick={onMaximize}
        className="flex h-full w-[var(--sat-chrome-caption-button-width)] rounded-none items-center justify-center text-[var(--sat-text-muted)] transition-colors hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)] hover:text-[var(--sat-text-primary)] active:bg-[var(--sat-surface-3)]/80"
      >
        {isMaximized ? (
          <Icon name="copy" size={12} aria-hidden />
        ) : (
          <Icon name="square" size={12} aria-hidden />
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
        <Icon name="x" size={12} aria-hidden />
      </Button>
    </div>
  );
}
