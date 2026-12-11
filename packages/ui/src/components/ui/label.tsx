import { Label as LabelPrimitive } from "@ui-sdk/react/label";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type { PartRender } from "./popup-placement";

export interface LabelProps
  extends Omit<React.ComponentProps<"label">, "children"> {
  render?: PartRender<Record<string, never>>;
  children?: React.ReactNode;
}

/**
 * Label — wraps the vendor label part, which names any control by htmlFor
 * or wrapping (including non-labelable controls like a slider thumb) and
 * activates the control on a press. The vendor renders `data-slot="label"`.
 */
function Label({ className, render, ...props }: LabelProps) {
  return (
    <LabelPrimitive
      render={render}
      className={cn(
        "sat-type-compact font-medium text-[var(--sat-text-secondary)]",
        className,
      )}
      {...props}
    />
  );
}

export { Label };
