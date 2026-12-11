import { Separator as SeparatorPrimitive } from "@ui-sdk/react/separator";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type { PartRender } from "./popup-placement";

export interface SeparatorStateProps {
  orientation: "horizontal" | "vertical";
}

export interface SeparatorProps
  extends Omit<React.HTMLAttributes<HTMLDivElement>, "children"> {
  orientation?: "horizontal" | "vertical";
  decorative?: boolean;
  render?: PartRender<SeparatorStateProps>;
  children?: React.ReactNode;
}

function Separator({
  className,
  orientation = "horizontal",
  decorative = true,
  render,
  ...props
}: SeparatorProps) {
  return (
    <SeparatorPrimitive
      orientation={orientation}
      decorative={decorative}
      render={render}
      className={cn(
        "bg-[var(--sat-layout-border)] shrink-0 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:w-px data-[orientation=vertical]:self-stretch",
        className,
      )}
      {...props}
    />
  );
}

export { Separator };
