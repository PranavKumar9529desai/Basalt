import {
  Switch as SwitchPrimitive,
  SwitchThumb as SwitchThumbPrimitive,
} from "@ui-sdk/react/switch";
import { cn } from "@workspace/ui/lib/utils";
import * as React from "react";

export interface SwitchRootProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value"> {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  value?: string;
  readOnly?: boolean;
  required?: boolean;
  children?: React.ReactNode;
}

function SwitchRoot({
  className,
  onCheckedChange,
  children,
  ...props
}: SwitchRootProps) {
  return (
    <SwitchPrimitive
      data-slot="switch"
      className={cn(
        "relative inline-block h-5 w-10 shrink-0 rounded-full bg-[var(--sat-surface-3)] transition-colors data-[checked]:bg-[var(--sat-accent-primary)] focus-visible:outline-hidden focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-accent-primary)] disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      onCheckedChange={
        onCheckedChange ? (next) => onCheckedChange(next) : undefined
      }
      {...props}
    >
      {children}
    </SwitchPrimitive>
  );
}

export interface SwitchThumbProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  children?: React.ReactNode;
}

function SwitchThumb({ className, ...props }: SwitchThumbProps) {
  return (
    <SwitchThumbPrimitive
      data-slot="switch-thumb"
      className={cn(
        "absolute top-1/2 left-0 block h-3.5 w-3.5 -translate-y-1/2 translate-x-[3px] rounded-full bg-white shadow-sm transition-transform data-[checked]:translate-x-[20px]",
        className,
      )}
      {...props}
    />
  );
}

/** Compound namespace — mirrors `Switch.Root`/`Switch.Thumb` usage. */
const Switch = {
  Root: SwitchRoot,
  Thumb: SwitchThumb,
};

export { Switch, SwitchRoot, SwitchThumb };
