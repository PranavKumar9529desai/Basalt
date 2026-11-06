import type { ComponentProps, ReactElement, ReactNode } from "react";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "./ui/tooltip";

export interface ToolbarIconButtonProps {
  /** Tooltip text and accessible name — never a native `title`. */
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  /** Pressed/on state (e.g. a toggle the user has enabled). */
  active?: boolean;
  /**
   * Replace the default ghost Button trigger, for buttons that must also be
   * another primitive's trigger (e.g. a `DropdownMenuTrigger`).
   */
  render?: ReactElement;
  /** Extra Button classes — size/shape overrides for a specific toolbar. */
  className?: string;
  size?: ComponentProps<typeof Button>["size"];
  disabled?: boolean;
}

/**
 * Icon-only toolbar control with the workbench's tooltip treatment. Use this
 * instead of `title="…"` on dock/dock-strip buttons: the native tooltip is OS
 * chrome (grey box, OS font, 1s delay) and looks nothing like the rest of the
 * shell.
 */
export function ToolbarIconButton({
  label,
  icon,
  onClick,
  active,
  render,
  className,
  size = "icon-sm",
  disabled,
}: ToolbarIconButtonProps) {
  const trigger = render ?? (
    <Button
      type="button"
      variant="ghost"
      size={size}
      disabled={disabled}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]",
        active && "bg-[var(--sat-surface-3)] text-[var(--sat-accent-primary)]",
        className,
      )}
    >
      {icon}
    </Button>
  );

  return (
    <Tooltip>
      <TooltipTrigger render={trigger} />
      <TooltipContent side="bottom">
        <span className="sat-type-compact">{label}</span>
      </TooltipContent>
    </Tooltip>
  );
}
