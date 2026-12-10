import {
  Tooltip as TooltipPrimitive,
  TooltipArrow as TooltipArrowPrimitive,
  TooltipContent as TooltipContentPrimitive,
  TooltipTrigger as TooltipTriggerPrimitive,
} from "@ui-sdk/react/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";

export interface TooltipProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  delay?: number;
  disabled?: boolean;
  children?: React.ReactNode;
}

function Tooltip({
  delay = 400,
  onOpenChange,
  ...props
}: TooltipProps) {
  return (
    <TooltipPrimitive
      delay={delay}
      onOpenChange={
        onOpenChange ? (next) => onOpenChange(next) : undefined
      }
      {...props}
    />
  );
}

export interface TooltipTriggerProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "onChange" | "value"
  > {
  render?:
    | React.ReactElement
    | ((
        props: Record<string, unknown>,
        state: { open: boolean },
      ) => React.ReactElement);
  children?: React.ReactNode;
}

function TooltipTrigger({ ...props }: TooltipTriggerProps) {
  return (
    <TooltipTriggerPrimitive data-slot="tooltip-trigger" {...props} />
  );
}

export interface TooltipContentProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  sideOffset?: number;
  alignOffset?: number;
  children?: React.ReactNode;
}

function TooltipContent({
  className,
  side = "top",
  sideOffset = 4,
  align = "center",
  alignOffset = 0,
  children,
  ...props
}: TooltipContentProps) {
  return (
    <TooltipContentPrimitive
      data-slot="tooltip-content"
      side={side}
      sideOffset={sideOffset}
      align={align}
      alignOffset={alignOffset}
      className={cn(
        "data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] px-3 py-2 sat-type-body leading-normal bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-md)] w-fit max-w-[300px] origin-(--transform-origin)",
        className,
      )}
      {...props}
    >
      {children}
      <TooltipArrowPrimitive className="size-2.5 translate-y-[calc(-50%-2px)] rotate-45 rounded-[2px] bg-[var(--sat-surface-3)] fill-[var(--sat-surface-3)] data-[side=bottom]:top-1 data-[side=left]:top-1/2! data-[side=left]:-right-1 data-[side=left]:-translate-y-1/2 data-[side=right]:top-1/2! data-[side=right]:-left-1 data-[side=right]:-translate-y-1/2 data-[side=top]:-bottom-2.5" />
    </TooltipContentPrimitive>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent };
