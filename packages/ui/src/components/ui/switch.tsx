import {
  Switch as SwitchPrimitive,
  SwitchThumb as SwitchThumbPrimitive,
  createSwitchController,
  type SwitchCheckedChangeReason,
  type SwitchController,
} from "@ui-sdk/react/switch";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type {
  ChangeDetails,
  PartRender,
} from "./popup-placement";
export type { SwitchCheckedChangeReason };

export interface SwitchStateProps {
  checked: boolean;
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
}

export interface SwitchRootProps
  extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "value"> {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (
    checked: boolean,
    details: ChangeDetails<SwitchCheckedChangeReason>,
  ) => void;
  controller?: SwitchController;
  value?: string;
  readOnly?: boolean;
  required?: boolean;
  render?: PartRender<SwitchStateProps>;
  children?: React.ReactNode;
}

/** Root auto-renders its thumb when no children are given (convenience form). */
function SwitchRoot({
  className,
  onCheckedChange,
  controller,
  render,
  children,
  ...props
}: SwitchRootProps) {
  return (
    <SwitchPrimitive
      data-slot="switch"
      controller={controller}
      render={render}
      className={cn(
        "relative inline-block h-5 w-9 shrink-0 rounded-full bg-[var(--sat-surface-3)] ring-1 ring-inset ring-[var(--sat-layout-border)] transition-colors data-[checked]:bg-[var(--sat-accent-fill)] data-[checked]:ring-transparent focus-visible:outline-hidden focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-accent-primary)] disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      onCheckedChange={
        onCheckedChange
          ? (next, details) => onCheckedChange(next, details)
          : undefined
      }
      {...props}
    >
      {children ?? <SwitchThumb />}
    </SwitchPrimitive>
  );
}

export interface SwitchThumbProps
  extends Omit<React.HTMLAttributes<HTMLSpanElement>, "children"> {
  render?: PartRender<SwitchStateProps>;
  children?: React.ReactNode;
}

function SwitchThumb({ className, render, ...props }: SwitchThumbProps) {
  return (
    <SwitchThumbPrimitive
      data-slot="switch-thumb"
      render={render}
      className={cn(
        "absolute top-1/2 left-0 block h-3.5 w-3.5 -translate-y-1/2 translate-x-[3px] rounded-full bg-[var(--sat-control-thumb-bg)] shadow-sm transition-transform data-[checked]:translate-x-[19px]",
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

export { Switch, createSwitchController };
