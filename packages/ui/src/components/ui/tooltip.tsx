import {
  Tooltip as TooltipPrimitive,
  TooltipArrow as TooltipArrowPrimitive,
  TooltipContent as TooltipContentPrimitive,
  TooltipTrigger as TooltipTriggerPrimitive,
  createTooltipController,
  type TooltipController,
  type TooltipOpenChangeReason,
} from "@ui-sdk/react/tooltip";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import {
  resolvePopupPlacement,
  tooltipContentClassName,
  type ChangeDetails,
  type PartRender,
  type PopupSide,
} from "./popup-placement";

export type { TooltipOpenChangeReason };

export interface TooltipProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (
    open: boolean,
    details: ChangeDetails<TooltipOpenChangeReason>,
  ) => void;
  controller?: TooltipController;
  delay?: number;
  disabled?: boolean;
  children?: React.ReactNode;
}

function Tooltip({ delay = 400, onOpenChange, ...props }: TooltipProps) {
  return (
    <TooltipPrimitive
      delay={delay}
      onOpenChange={
        onOpenChange
          ? (next, details) => onOpenChange(next, details)
          : undefined
      }
      {...props}
    />
  );
}

export interface TooltipTriggerStateProps {
  open: boolean;
}

export interface TooltipTriggerProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "onChange" | "value"
  > {
  render?: PartRender<TooltipTriggerStateProps>;
  children?: React.ReactNode;
}

function TooltipTrigger({ ...props }: TooltipTriggerProps) {
  return (
    <TooltipTriggerPrimitive data-slot="tooltip-trigger" {...props} />
  );
}

export interface TooltipContentStateProps {
  open: boolean;
}

export interface TooltipContentProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onChange"> {
  side?: PopupSide;
  align?: "start" | "center" | "end";
  sideOffset?: number;
  alignOffset?: number;
  collisionPadding?: number;
  render?: PartRender<TooltipContentStateProps>;
  children?: React.ReactNode;
}

function TooltipContent({
  className,
  side = "top",
  sideOffset = 4,
  align = "center",
  alignOffset = 0,
  collisionPadding = 0,
  render,
  children,
  ...props
}: TooltipContentProps) {
  const placement = resolvePopupPlacement({
    side,
    align,
    sideOffset,
    alignOffset,
    collisionPadding,
  });
  return (
    <TooltipContentPrimitive
      data-slot="tooltip-content"
      side={placement.side}
      sideOffset={placement.sideOffset}
      align={placement.align}
      alignOffset={placement.alignOffset}
      collisionPadding={placement.collisionPadding}
      render={render}
      className={cn(tooltipContentClassName(), className)}
      {...props}
    >
      {children}
      <TooltipArrowPrimitive className="size-2.5 translate-y-[calc(-50%-2px)] rotate-45 rounded-[2px] bg-[var(--sat-surface-3)] fill-[var(--sat-surface-3)] data-[side=bottom]:top-1 data-[side=left]:top-1/2! data-[side=left]:-right-1 data-[side=left]:-translate-y-1/2 data-[side=right]:top-1/2! data-[side=right]:-left-1 data-[side=right]:-translate-y-1/2 data-[side=top]:-bottom-2.5" />
    </TooltipContentPrimitive>
  );
}

export { Tooltip, TooltipTrigger, TooltipContent, createTooltipController };
