import { PopoverContent as PopoverContentPrimitive } from "@ui-sdk/react/popover";
import type * as React from "react";
import {
  popoverContentClassName,
  resolvePopupPlacement,
  type PopupAlign,
  type PopupAnchor,
  type PopupFinalFocus,
  type PopupInitialFocus,
  type PopupSide,
  type PopupSurfaceState,
} from "./popup-placement";

export interface PopupSurfaceProps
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

function PopupSurface({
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
  className,
  children,
  ...props
}: PopupSurfaceProps) {
  const placement = resolvePopupPlacement({
    side,
    align,
    sideOffset,
    alignOffset,
    collisionPadding,
  });
  return (
    <PopoverContentPrimitive
      data-slot="popover-content"
      side={placement.side}
      align={placement.align}
      sideOffset={placement.sideOffset}
      alignOffset={placement.alignOffset}
      collisionPadding={placement.collisionPadding}
      anchor={anchor}
      initialFocus={initialFocus}
      finalFocus={finalFocus}
      keepMounted={keepMounted}
      inline={inline}
      render={render}
      className={popoverContentClassName(className)}
      {...props}
    >
      {children}
    </PopoverContentPrimitive>
  );
}

// Internal by convention: PopoverContent imports this directly; not a public surface.
export { PopupSurface };
