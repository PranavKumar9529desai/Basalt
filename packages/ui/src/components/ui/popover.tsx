import {
  Popover as PopoverPrimitive,
  PopoverDescription as PopoverDescriptionPrimitive,
  PopoverTitle as PopoverTitlePrimitive,
  PopoverTrigger as PopoverTriggerPrimitive,
  createPopoverController,
  type PopoverController,
} from "@ui-sdk/react/popover";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type {
  OpenChangeDetails,
  PartRender,
} from "./popup-placement";
import { PopupSurface, type PopupSurfaceProps } from "./popup-surface";

export type PopoverOpenChangeReason =
  | "trigger-press"
  | "trigger-hover"
  | "outside-press"
  | "escape-key"
  | "focus-out"
  | "window-blur"
  | "close-press"
  | "back"
  | "shortcut"
  | "swipe"
  | "anchor-hidden"
  | "imperative";

export type PopoverOpenChangeDetails =
  OpenChangeDetails<PopoverOpenChangeReason>;

export interface PopoverProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: PopoverOpenChangeDetails) => void;
  controller?: PopoverController;
  children?: React.ReactNode;
}

function Popover({ onOpenChange, ...props }: PopoverProps) {
  return (
    <PopoverPrimitive
      onOpenChange={
        onOpenChange
          ? (next, details) => onOpenChange(next, details)
          : undefined
      }
      {...props}
    />
  );
}

export interface PopoverTriggerStateProps {
  open: boolean;
  disabled: boolean;
}

export interface PopoverTriggerProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "value" | "defaultValue" | "onChange"
  > {
  render?: PartRender<PopoverTriggerStateProps>;
  children?: React.ReactNode;
}

function PopoverTrigger({ ...props }: PopoverTriggerProps) {
  return (
    <PopoverTriggerPrimitive data-slot="popover-trigger" {...props} />
  );
}

export type PopoverContentProps = PopupSurfaceProps;

function PopoverContent({
  side,
  align,
  sideOffset,
  alignOffset,
  collisionPadding,
  anchor,
  initialFocus,
  finalFocus,
  keepMounted,
  inline,
  render,
  children,
  ...props
}: PopoverContentProps) {
  return (
    <PopupSurface
      side={side}
      align={align}
      sideOffset={sideOffset}
      alignOffset={alignOffset}
      collisionPadding={collisionPadding}
      anchor={anchor}
      initialFocus={initialFocus}
      finalFocus={finalFocus}
      keepMounted={keepMounted}
      inline={inline}
      render={render}
      {...props}
    >
      {children}
    </PopupSurface>
  );
}

function PopoverHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="popover-header"
      className={cn("flex flex-col gap-0.5 sat-type-body", className)}
      {...props}
    />
  );
}

export interface PopoverTitleProps
  extends Omit<React.HTMLAttributes<HTMLHeadingElement>, "children"> {
  render?: PartRender<Record<string, never>>;
  children?: React.ReactNode;
}

function PopoverTitle({ className, ...props }: PopoverTitleProps) {
  return (
    <PopoverTitlePrimitive
      data-slot="popover-title"
      className={cn("font-medium", className)}
      {...props}
    />
  );
}

export interface PopoverDescriptionProps
  extends Omit<React.HTMLAttributes<HTMLParagraphElement>, "children"> {
  render?: PartRender<Record<string, never>>;
  children?: React.ReactNode;
}

function PopoverDescription({ className, ...props }: PopoverDescriptionProps) {
  return (
    <PopoverDescriptionPrimitive
      data-slot="popover-description"
      className={cn("text-[var(--sat-text-muted)]", className)}
      {...props}
    />
  );
}

export {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  createPopoverController,
};
