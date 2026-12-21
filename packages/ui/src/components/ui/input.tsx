import {
  Input as InputPrimitive,
  InputClear as InputClearPrimitive,
  InputGroup as InputGroupPrimitive,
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
        "border-[var(--sat-layout-border)] hover:border-[color-mix(in_oklch,var(--sat-text-muted)_45%,var(--sat-layout-border))] focus-visible:border-[var(--sat-accent-fill)] focus-visible:ring-[length:var(--sat-focus-width)] focus-visible:ring-[var(--sat-control-focus-ring)]/40 aria-invalid:ring-[var(--sat-state-danger)]/20 aria-invalid:border-[var(--sat-state-danger)] disabled:bg-[var(--sat-surface-3)]/50 h-[30px] rounded-[6px] border bg-transparent px-2 py-1 sat-type-default text-[var(--sat-text-primary)] transition-colors file:h-6 file:font-medium aria-invalid:ring-3 file:text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] w-full min-w-0 outline-hidden file:inline-flex file:border-0 file:bg-transparent disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

const GROUP_HEIGHT = {
  sm: "h-7",
  default: "h-[30px]",
  lg: "h-9",
} as const;

export type InputGroupSize = keyof typeof GROUP_HEIGHT;

export interface InputGroupProps extends React.HTMLAttributes<HTMLDivElement> {
  ref?: React.Ref<HTMLDivElement>;
  /** Field height; the inner Input stretches to it. */
  size?: InputGroupSize;
  /** "none" drops the border, surface background, and has-focus ring. */
  chrome?: "bordered" | "none";
}

/**
 * Input plus the text and buttons around it. Pressing the group's own text or
 * icons focuses the field, and the focus ring lives on the group
 * (unless `chrome="none"`).
 */
function InputGroup({
  className,
  size = "default",
  chrome = "bordered",
  ...props
}: InputGroupProps) {
  return (
    <InputGroupPrimitive
      className={cn(
        "relative flex w-full min-w-0 items-center gap-1 transition-colors outline-hidden",
        chrome === "bordered" &&
          "rounded-[6px] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] has-[[data-slot=input]:focus-visible]:ring-[length:var(--sat-focus-width)] has-[[data-slot=input]:focus-visible]:ring-[var(--sat-control-focus-ring)] has-aria-invalid:border-[var(--sat-state-danger)]",
        GROUP_HEIGHT[size],
        "[&>[data-slot=input]]:h-full [&>[data-slot=input]]:rounded-none [&>[data-slot=input]]:border-0 [&>[data-slot=input]]:bg-transparent",
        chrome === "bordered" && "[&>[data-slot=input]]:focus-visible:ring-0",
        className,
      )}
      {...props}
    />
  );
}

export interface InputClearProps
  extends Omit<React.ComponentProps<"button">, "children"> {
  children?: React.ReactNode;
}

/**
 * Empties the grouped field and returns focus to it. The vendor renders it
 * only while there is text, and Escape in a filled field takes the same path,
 * so a surrounding dialog closes only once the input is empty.
 */
function InputClear({ className, children, ...props }: InputClearProps) {
  return (
    <InputClearPrimitive
      tabIndex={-1}
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-full text-[var(--sat-text-muted)] transition-colors hover:text-[var(--sat-text-primary)] focus-visible:ring-1 focus-visible:ring-[var(--sat-control-focus-ring)] focus-visible:outline-hidden",
        className,
      )}
      {...props}
    >
      {children}
    </InputClearPrimitive>
  );
}

export { Input, InputGroup, InputClear, createInputController };
