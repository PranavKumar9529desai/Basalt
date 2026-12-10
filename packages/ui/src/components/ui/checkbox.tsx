import { Icon } from "@workspace/ui/components/icons";
import {
  Checkbox as CheckboxPrimitive,
  CheckboxIndicator as CheckboxIndicatorPrimitive,
} from "@ui-sdk/react/checkbox";
import { cn } from "@workspace/ui/lib/utils";
import * as React from "react";

// checked accepts "indeterminate" as a value; presses report boolean (a press from mixed reports true).
export interface CheckboxRootProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value" | "defaultChecked"> {
  checked?: boolean | "indeterminate";
  defaultChecked?: boolean | "indeterminate";
  onCheckedChange?: (checked: boolean) => void;
  value?: string;
  readOnly?: boolean;
  required?: boolean;
  children?: React.ReactNode;
}

function CheckboxRoot({
  className,
  onCheckedChange,
  children,
  ...props
}: CheckboxRootProps) {
  return (
    <CheckboxPrimitive
      data-slot="checkbox"
      className={cn(
        "peer h-[18px] w-[18px] shrink-0 rounded-[4px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] transition-colors data-[checked]:border-[var(--sat-accent-primary)] data-[checked]:bg-[var(--sat-accent-primary)] data-[indeterminate]:border-[var(--sat-accent-primary)] data-[indeterminate]:bg-[var(--sat-accent-primary)] focus-visible:outline-hidden focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-accent-primary)] disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      onCheckedChange={
        onCheckedChange ? (next) => onCheckedChange(next === true) : undefined
      }
      {...props}
    >
      {children}
    </CheckboxPrimitive>
  );
}

export interface CheckboxIndicatorProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  keepMounted?: boolean;
  children?: React.ReactNode;
}

function CheckboxIndicator({
  className,
  children,
  keepMounted,
  ...props
}: CheckboxIndicatorProps) {
  return (
    <CheckboxIndicatorPrimitive
      data-slot="checkbox-indicator"
      keepMounted={keepMounted}
      className={cn(
        "flex items-center justify-center text-[var(--sat-text-inverse)]",
        className,
      )}
      {...props}
    >
      {(state) =>
        children ??
        (state.indeterminate ? (
          <Icon name="minus" className="h-3 w-3" />
        ) : (
          <Icon name="check" className="h-3 w-3" />
        ))
      }
    </CheckboxIndicatorPrimitive>
  );
}

/** Compound namespace — mirrors `Checkbox.Root`/`Checkbox.Indicator`. */
const Checkbox = {
  Root: CheckboxRoot,
  Indicator: CheckboxIndicator,
};

export { Checkbox, CheckboxRoot, CheckboxIndicator };
