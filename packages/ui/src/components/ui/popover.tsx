import {
  Popover as PopoverPrimitive,
  PopoverTrigger as PopoverTriggerPrimitive,
  createPopoverController,
  type PopoverController,
} from "@ui-sdk/react/popover";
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

export {
  Popover,
  PopoverContent,
  PopoverTrigger,
  createPopoverController,
};
