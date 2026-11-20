import { cn } from "@workspace/ui/lib/utils";
import * as React from "react";

/**
 * Label — shadcn-style primitives wrapper. This base-ui version has no
 * dedicated Label part, so this is a plain styled `<label>` following the
 * same data-slot / `cn` convention as the other ui/ primitives (ADR-001).
 * The a11y rule fires on the bare element; call sites always pass `htmlFor`.
 */
// eslint-disable-next-line jsx-a11y/label-has-associated-control -- primitives cannot know the control id; every call site passes htmlFor
function Label({ className, ...props }: React.ComponentProps<"label">) {
  return (
    // oxlint-disable-next-line jsx-a11y/label-has-associated-control -- primitives can't know the control id; call sites pass htmlFor
    <label
      data-slot="label"
      className={cn(
        "sat-type-compact font-medium text-[var(--sat-text-secondary)]",
        className,
      )}
      {...props}
    />
  );
}

export { Label };
