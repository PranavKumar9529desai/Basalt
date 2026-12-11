import { Icon } from "@workspace/ui/components/icons";
import {
  Checkbox as CheckboxPrimitive,
  CheckboxIndicator as CheckboxIndicatorPrimitive,
  createCheckboxController,
  type CheckboxCheckedChangeReason,
  type CheckboxController,
} from "@ui-sdk/react/checkbox";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type { ChangeDetails, PartRender } from "./popup-placement";

export type { CheckboxCheckedChangeReason };

export interface CheckboxStateProps {
  checked: boolean;
  indeterminate: boolean;
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
}

// checked accepts "indeterminate" as a value; the change callback forwards the
// vendor's boolean | "indeterminate" verbatim (a press from mixed reports true).
export interface CheckboxRootProps
  extends Omit<
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    "value" | "defaultChecked"
  > {
  checked?: boolean | "indeterminate";
  defaultChecked?: boolean | "indeterminate";
  onCheckedChange?: (
    checked: boolean | "indeterminate",
    details: ChangeDetails<CheckboxCheckedChangeReason>,
  ) => void;
  controller?: CheckboxController;
  value?: string;
  readOnly?: boolean;
  required?: boolean;
  render?: PartRender<CheckboxStateProps>;
  children?: React.ReactNode;
}

/** Root auto-renders its indicator when no children are given (convenience form). */
function CheckboxRoot({
  className,
  onCheckedChange,
  controller,
  render,
  children,
  ...props
}: CheckboxRootProps) {
  return (
    <CheckboxPrimitive
      data-slot="checkbox"
      controller={controller}
      render={render}
      className={cn(
        "peer h-[18px] w-[18px] shrink-0 rounded-[4px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] transition-colors data-[checked]:border-[var(--sat-accent-primary)] data-[checked]:bg-[var(--sat-accent-primary)] data-[indeterminate]:border-[var(--sat-accent-primary)] data-[indeterminate]:bg-[var(--sat-accent-primary)] focus-visible:outline-hidden focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-accent-primary)] disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      onCheckedChange={
        onCheckedChange
          ? (next, details) => onCheckedChange(next, details)
          : undefined
      }
      {...props}
    >
      {children ?? <CheckboxIndicator />}
    </CheckboxPrimitive>
  );
}

export interface CheckboxIndicatorProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  keepMounted?: boolean;
  render?: PartRender<CheckboxStateProps>;
  children?: React.ReactNode;
}

function CheckboxIndicator({
  className,
  children,
  keepMounted,
  render,
  ...props
}: CheckboxIndicatorProps) {
  return (
    <CheckboxIndicatorPrimitive
      data-slot="checkbox-indicator"
      keepMounted={keepMounted}
      render={render}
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

export { Checkbox, CheckboxRoot, CheckboxIndicator, createCheckboxController };
