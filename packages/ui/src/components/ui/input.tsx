import {
  Input as InputPrimitive,
  createInputController,
  type InputController,
  type InputValueChangeReason,
} from "@ui-sdk/react/input";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type { ChangeDetails, PartRender } from "./popup-placement";

export interface InputStateProps {
  filled: boolean;
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
}

export interface InputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    "value" | "defaultValue"
  > {
  ref?: React.Ref<HTMLInputElement>;
  value?: string | number | readonly string[] | null;
  defaultValue?: string | number | readonly string[] | null;
  onValueChange?: (
    value: string,
    details: ChangeDetails<InputValueChangeReason>,
  ) => void;
  controller?: InputController;
  render?: PartRender<InputStateProps>;
}

export type { InputValueChangeReason };

function Input({
  className,
  type,
  value,
  defaultValue,
  onValueChange,
  controller,
  render,
  ...props
}: InputProps) {
  return (
    <InputPrimitive
      type={type}
      value={value == null ? undefined : String(value)}
      defaultValue={defaultValue == null ? undefined : String(defaultValue)}
      onValueChange={onValueChange}
      controller={controller}
      render={render}
      className={cn(
        "border-[var(--sat-layout-border)] aria-invalid:ring-[var(--sat-state-danger)]/20 aria-invalid:border-[var(--sat-state-danger)] disabled:bg-[var(--sat-surface-3)]/50 h-[30px] rounded-[5px] border bg-transparent px-2 py-1 sat-type-default text-[var(--sat-text-primary)] transition-colors file:h-6 file:font-medium aria-invalid:ring-3 file:text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] w-full min-w-0 outline-hidden file:inline-flex file:border-0 file:bg-transparent disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Input, createInputController };
