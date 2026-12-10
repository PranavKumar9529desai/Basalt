import { PopoverContent as PopoverContentPrimitive } from "@ui-sdk/react/popover";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";

// Owns popup placement defaults (per-surface resolvers below) and shared surface classes.

export type PopupSide = "top" | "bottom" | "left" | "right" | "start" | "end";

export type PopupAlign = "start" | "center" | "end";

export type PopupAnchor =
  | HTMLElement
  | { x: number; y: number }
  | {
      getBoundingClientRect: () => {
        x: number;
        y: number;
        width: number;
        height: number;
      };
    }
  | string
  | null;

export type PopupInitialFocus =
  | "auto"
  | "content"
  | "none"
  | (string & {})
  | HTMLElement
  | (() => HTMLElement | null | undefined);

export type PopupFinalFocus =
  | "trigger"
  | "none"
  | (string & {})
  | HTMLElement
  | (() => HTMLElement | null | undefined);

export interface PopupPlacementProps {
  side?: PopupSide;
  align?: PopupAlign;
  sideOffset?: number;
  alignOffset?: number;
  collisionPadding?: number;
}

export interface ResolvedPopupPlacement {
  side: PopupSide;
  align: PopupAlign;
  sideOffset: number;
  alignOffset: number;
  collisionPadding: number;
}

export const POPUP_PLACEMENT_DEFAULTS: ResolvedPopupPlacement = {
  side: "bottom",
  align: "center",
  sideOffset: 4,
  alignOffset: 0,
  collisionPadding: 12,
};

export function resolvePopupPlacement(
  props: PopupPlacementProps,
): ResolvedPopupPlacement {
  return {
    side: props.side ?? POPUP_PLACEMENT_DEFAULTS.side,
    align: props.align ?? POPUP_PLACEMENT_DEFAULTS.align,
    sideOffset: props.sideOffset ?? POPUP_PLACEMENT_DEFAULTS.sideOffset,
    alignOffset: props.alignOffset ?? POPUP_PLACEMENT_DEFAULTS.alignOffset,
    collisionPadding:
      props.collisionPadding ?? POPUP_PLACEMENT_DEFAULTS.collisionPadding,
  };
}

export type MenuPlacementSurface = "dropdown" | "context";

/** Menu placement defaults per surface; callers pass overrides only. */
export function resolveMenuPlacement(
  surface: MenuPlacementSurface,
  props: PopupPlacementProps,
): ResolvedPopupPlacement {
  return resolvePopupPlacement({
    side: props.side ?? (surface === "context" ? "right" : undefined),
    align: props.align ?? "start",
    sideOffset: props.sideOffset ?? (surface === "context" ? 0 : 2),
    alignOffset: props.alignOffset ?? (surface === "context" ? 4 : undefined),
    collisionPadding: props.collisionPadding,
  });
}

/** Select placement defaults; callers pass overrides only. */
export function resolveSelectPlacement(
  props: PopupPlacementProps,
): ResolvedPopupPlacement {
  return resolvePopupPlacement({
    ...props,
    align: props.align ?? "start",
  });
}

export function popupSurfaceClassName(className?: string): string {
  return cn(
    "flex max-h-[min(var(--available-height),calc(100vh-1.5rem))] w-auto max-w-[calc(100vw-1.5rem)] origin-(--transform-origin) flex-col gap-2.5 overflow-x-hidden overflow-y-auto overscroll-contain rounded-lg bg-popover p-2.5 sat-type-body text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
    className,
  );
}

export interface PopupSurfaceState {
  open: boolean;
  modal: boolean | "trap-focus";
  presentation: "popover" | "sheet";
  payload: unknown;
}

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
      className={popupSurfaceClassName(className)}
      {...props}
    >
      {children}
    </PopoverContentPrimitive>
  );
}

export { PopupSurface };
