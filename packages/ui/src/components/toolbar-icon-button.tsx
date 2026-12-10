import type { ComponentProps, MouseEvent, ReactElement, ReactNode } from "react";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

type ButtonPassThrough = Omit<
  ComponentProps<typeof Button>,
  | "onClick"
  | "className"
  | "disabled"
  | "size"
  | "variant"
  | "children"
  | "type"
  | "aria-label"
  | "render"
  | "ref"
  | "title"
>;

export interface ToolbarIconButtonProps extends ButtonPassThrough {
  /** Tooltip text. The accessible name defaults to this value. */
  label: string;
  /** Accessible name, when it differs from the tooltip text. */
  ariaLabel?: string;
  icon?: ReactNode;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  /** Pressed/on state (e.g. a toggle the user has enabled). */
  active?: boolean;
  /**
   * Wrap the built button in another primitive's trigger, e.g.
   * `(trigger) => <DropdownMenuTrigger render={trigger} />`. The built
   * button keeps its icon, click handler, disabled and active state.
   */
  composeTrigger?: (trigger: ReactElement) => ReactElement;
  /** Extra Button classes — size/shape overrides for a specific toolbar. */
  className?: string;
  size?: ComponentProps<typeof Button>["size"];
  variant?: ComponentProps<typeof Button>["variant"];
  disabled?: boolean;
  tooltipSide?: "top" | "right" | "bottom" | "left";
  tooltipSideOffset?: number;
}

/**
 * Icon-only toolbar control with the workbench's tooltip treatment. Use this
 * instead of `title="…"` on dock/dock-strip buttons: the native tooltip is OS
 * chrome (grey box, OS font, 1s delay) and looks nothing like the rest of the
 * shell.
 */
export function ToolbarIconButton({
  label,
  ariaLabel,
  icon,
  onClick,
  active,
  composeTrigger,
  className,
  size = "icon-sm",
  variant = "ghost",
  disabled,
  tooltipSide = "bottom",
  tooltipSideOffset,
  ...buttonProps
}: ToolbarIconButtonProps) {
  const button = (
    <Button
      {...buttonProps}
      type="button"
      variant={variant}
      size={size}
      disabled={disabled}
      focusableWhenDisabled={disabled ? true : undefined}
      aria-label={ariaLabel ?? label}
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
  const trigger = composeTrigger ? composeTrigger(button) : button;

  return (
    <Tooltip>
      <TooltipTrigger render={trigger} />
      <TooltipContent side={tooltipSide} sideOffset={tooltipSideOffset}>
        <span className="sat-type-compact">{label}</span>
      </TooltipContent>
    </Tooltip>
  );
}
