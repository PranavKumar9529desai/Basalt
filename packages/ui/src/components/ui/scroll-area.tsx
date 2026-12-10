import {
  ScrollArea as ScrollAreaPrimitive,
  ScrollAreaContent as ScrollAreaContentPrimitive,
  ScrollAreaCorner as ScrollAreaCornerPrimitive,
  ScrollAreaScrollbar as ScrollAreaScrollbarPrimitive,
  ScrollAreaThumb as ScrollAreaThumbPrimitive,
  ScrollAreaViewport as ScrollAreaViewportPrimitive,
} from "@ui-sdk/react/scroll-area";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";

export type ScrollAreaVisibility = "hover" | "scroll" | "auto" | "always";

export interface ScrollAreaProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "onScroll"> {
  ref?: React.Ref<HTMLDivElement>;
  /** Ref forwarded to the native scroller (the viewport element). */
  viewportRef?: React.Ref<HTMLDivElement>;
  /** When the custom scrollbars show. */
  type?: ScrollAreaVisibility;
  /** How long scrollbars stay after they stop being needed, in ms. */
  scrollHideDelay?: number;
  /** Keep the end in view while content grows. */
  stickToEnd?: boolean;
  children?: React.ReactNode;
}

function ScrollArea({
  className,
  children,
  viewportRef,
  type,
  scrollHideDelay,
  stickToEnd,
  ...props
}: ScrollAreaProps) {
  return (
    <ScrollAreaPrimitive
      data-slot="scroll-area"
      type={type}
      scrollHideDelay={scrollHideDelay}
      stickToEnd={stickToEnd}
      className={cn("relative overflow-hidden", className)}
      {...props}
    >
      <ScrollAreaViewportPrimitive
        ref={viewportRef}
        className="h-full w-full rounded-[inherit]"
      >
        <ScrollAreaContentPrimitive>{children}</ScrollAreaContentPrimitive>
      </ScrollAreaViewportPrimitive>
      <ScrollBar />
      <ScrollAreaCornerPrimitive />
    </ScrollAreaPrimitive>
  );
}

export interface ScrollBarProps
  extends React.HTMLAttributes<HTMLDivElement> {
  orientation?: "vertical" | "horizontal";
  children?: React.ReactNode;
}

function ScrollBar({
  className,
  orientation = "vertical",
  children,
  ...props
}: ScrollBarProps) {
  return (
    <ScrollAreaScrollbarPrimitive
      data-slot="scroll-area-scrollbar"
      orientation={orientation}
      className={cn(
        "flex touch-none opacity-0 select-none transition-opacity data-[visible]:opacity-100",
        orientation === "vertical" &&
          "h-full w-2.5 border-l border-l-transparent p-[1px]",
        orientation === "horizontal" &&
          "h-2.5 flex-col border-t border-t-transparent p-[1px]",
        className,
      )}
      {...props}
    >
      {children ?? (
        <ScrollAreaThumbPrimitive className="relative rounded-full bg-border" />
      )}
    </ScrollAreaScrollbarPrimitive>
  );
}

export { ScrollArea, ScrollBar };
