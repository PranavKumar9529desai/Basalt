import { Input as InputPrimitive } from "@ui-sdk/react/input";
import { cn } from "@workspace/ui/lib/utils";
import * as React from "react";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  ref?: React.Ref<HTMLInputElement>;
}

function Input({ className, type, value, defaultValue, ...props }: InputProps) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      value={value == null ? undefined : String(value)}
      defaultValue={defaultValue == null ? undefined : String(defaultValue)}
      className={cn(
        "dark:bg-input/30 border-input aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 disabled:bg-input/50 dark:disabled:bg-input/80 h-[30px] rounded-[5px] border bg-transparent px-2 py-1 sat-type-default transition-colors file:h-6 file:font-medium aria-invalid:ring-3 file:text-foreground placeholder:text-muted-foreground w-full min-w-0 outline-hidden file:inline-flex file:border-0 file:bg-transparent disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
