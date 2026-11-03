import { IconX } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { cn } from "@workspace/ui/lib/utils";

export interface PaletteCloseButtonProps {
  onClick?: () => void;
  className?: string;
}

/**
 * Muted × glyph that dismisses the containing palette.
 *
 * Matches Obsidian's `.search-input-clear-button`: a transparent 28px hit
 * area with a familiar color-only hover, so the header row stays one surface
 * instead of sprouting a second filled chip.
 */
export function PaletteCloseButton({
  onClick,
  className,
}: PaletteCloseButtonProps) {
  return (
    <Button
      aria-label="Close"
      variant="sat-ghost"
      size="icon-sm"
      onClick={onClick}
      className={cn(
        "rounded-full shrink-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
        className,
      )}
    >
      <IconX size={14} strokeWidth={2} />
    </Button>
  );
}
