import type { ReactElement } from "react";
import { cn } from "@workspace/ui/lib/utils";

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

/**
 * How the user caused a change, as the vendor reports it in details.source.
 * Mirrors the UI SDK ChangeSource vocabulary; adapters forward the vendor
 * details object verbatim, so this stays a structural copy, not a conversion.
 */
export type ChangeSource =
  | "mouse"
  | "touch"
  | "pen"
  | "keyboard"
  | "virtual"
  | "programmatic"
  | "agent";

/**
 * The second argument every adapter root callback receives after the new
 * value: why it changed (reason), the DOM event behind it when there is
 * one, source, and cancel() to stop the change. Vendor details objects
 * are forwarded verbatim; extra vendor fields (e.g. a slider thumb)
 * ride along on narrower intersections at the call site.
 */
export interface ChangeDetails<Reason extends string = string> {
  reason: Reason;
  event?: Event;
  source?: ChangeSource;
  cancel: () => void;
  canceled?: boolean;
}

/** Change details for open-state callbacks; returnValue names what closed it. */
export interface OpenChangeDetails<Reason extends string = string>
  extends ChangeDetails<Reason> {
  returnValue?: string;
}

/**
 * The one render prop type for adapter parts: an element that receives
 * the part's props, or a function of the props and the part's state.
 */
export type PartRender<State> =
  | ReactElement
  | ((props: Record<string, unknown>, state: State) => ReactElement);

export const POPUP_ANIMATION_CLASS =
  "data-open:animate-in data-closed:animate-out data-closed:fade-out-0 data-open:fade-in-0 data-closed:zoom-out-95 data-open:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2";

export const POPUP_SCROLL_CLASS =
  "max-h-[min(var(--available-height),calc(100vh-1.5rem))] overflow-x-hidden overflow-y-auto overscroll-contain";

export function popoverContentClassName(className?: string): string {
  return cn(
    "flex w-auto max-w-[calc(100vw-1.5rem)] origin-(--transform-origin) flex-col gap-2.5 rounded-lg bg-[var(--sat-surface-2)] p-2.5 sat-type-body text-[var(--sat-text-primary)] shadow-md ring-1 ring-[var(--sat-layout-border)] outline-hidden duration-100",
    POPUP_ANIMATION_CLASS,
    POPUP_SCROLL_CLASS,
    className,
  );
}

/** Retained name for popup-surface.tsx (T01-owned); same builder output. */
export const popupSurfaceClassName = popoverContentClassName;

export function menuContentClassName(className?: string): string {
  return cn(
    POPUP_ANIMATION_CLASS,
    POPUP_SCROLL_CLASS,
    "max-w-[calc(100vw-1.5rem)] origin-(--transform-origin) min-w-40 rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-1.5 shadow-[var(--sat-shadow-lg)] outline-hidden",
    className,
  );
}

export function selectContentClassName(className?: string): string {
  return cn(
    POPUP_ANIMATION_CLASS,
    POPUP_SCROLL_CLASS,
    "min-w-[160px] max-w-[calc(100vw-1.5rem)] origin-(--transform-origin) rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden",
    className,
  );
}

/** Tooltip content skips the scroll classes; it sizes to its text. */
export function tooltipContentClassName(className?: string): string {
  return cn(
    POPUP_ANIMATION_CLASS,
    "rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] px-3 py-2 sat-type-body leading-normal bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] shadow-[var(--sat-shadow-md)] w-fit max-w-[300px] origin-(--transform-origin)",
    className,
  );
}

export interface PopupSurfaceState {
  open: boolean;
  modal: boolean | "trap-focus";
  presentation: "popover" | "sheet";
  payload: unknown;
}
