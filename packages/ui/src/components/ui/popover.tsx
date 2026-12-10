import {
  Popover as PopoverPrimitive,
  PopoverDescription as PopoverDescriptionPrimitive,
  PopoverTitle as PopoverTitlePrimitive,
  PopoverTrigger as PopoverTriggerPrimitive,
} from "@ui-sdk/react/popover";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type {
  PopupAlign,
  PopupAnchor,
  PopupFinalFocus,
  PopupInitialFocus,
  PopupSide,
  PopupSurfaceState,
} from "./popup-placement";
import { PopupSurface } from "./popup-surface";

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

export interface PopoverOpenChangeDetails {
  reason: PopoverOpenChangeReason;
}

export interface PopoverProps {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean, details: PopoverOpenChangeDetails) => void;
  children?: React.ReactNode;
}

function Popover({ onOpenChange, ...props }: PopoverProps) {
  return (
    <PopoverPrimitive
      onOpenChange={
        onOpenChange
          ? (next, details) => onOpenChange(next, { reason: details.reason })
          : undefined
      }
      {...props}
    />
  );
}

export interface PopoverTriggerProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "value" | "defaultValue" | "onChange"
  > {
  render?:
    | React.ReactElement
    | ((
        props: Record<string, unknown>,
        state: { open: boolean; disabled: boolean },
      ) => React.ReactElement);
  children?: React.ReactNode;
}

function PopoverTrigger({ ...props }: PopoverTriggerProps) {
  return (
    <PopoverTriggerPrimitive data-slot="popover-trigger" {...props} />
  );
}

export interface PopoverContentProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  side?: PopupSide;
  align?: PopupAlign;
  sideOffset?: number;
  alignOffset?: number;
  collisionPadding?: number;
  anchor?: PopupAnchor;
  initialFocus?: PopupInitialFocus;
  finalFocus?: PopupFinalFocus;
  keepMounted?: boolean;
  inline?: boolean;
  render?:
    | React.ReactElement
    | ((
        props: Record<string, unknown>,
        state: PopupSurfaceState,
      ) => React.ReactElement);
  children?: React.ReactNode;
}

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
  render?:
    | React.ReactElement
    | ((
        props: Record<string, unknown>,
        state: Record<string, never>,
      ) => React.ReactElement);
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
  render?:
    | React.ReactElement
    | ((
        props: Record<string, unknown>,
        state: Record<string, never>,
      ) => React.ReactElement);
  children?: React.ReactNode;
}

function PopoverDescription({ className, ...props }: PopoverDescriptionProps) {
  return (
    <PopoverDescriptionPrimitive
      data-slot="popover-description"
      className={cn("text-muted-foreground", className)}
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
};
