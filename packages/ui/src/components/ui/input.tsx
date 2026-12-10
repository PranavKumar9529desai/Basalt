import { Input as InputPrimitive } from "@base-ui/react/input";
import { cn } from "@workspace/ui/lib/utils";
import * as React from "react";

// Focus cue is a neutral border shift only: no ring, following the
// command palette input. The invalid ring above remains the error cue.
function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "dark:bg-input/30 border-input focus-visible:border-[var(--sat-text-secondary)] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 disabled:bg-input/50 dark:disabled:bg-input/80 h-[30px] rounded-[5px] border bg-transparent px-2 py-1 sat-type-default transition-colors file:h-6 file:font-medium aria-invalid:ring-3 file:text-foreground placeholder:text-muted-foreground w-full min-w-0 outline-hidden file:inline-flex file:border-0 file:bg-transparent disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
