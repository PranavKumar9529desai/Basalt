import {
  Textarea as TextareaPrimitive,
  type InputController,
  type InputValueChangeReason,
  type TextareaSubmitDetails,
} from "@ui-sdk/react/textarea";
import { cn } from "@workspace/ui/lib/utils";
import type * as React from "react";
import type { ChangeDetails, PartRender } from "./popup-placement";

export interface TextareaStateProps {
  filled: boolean;
  disabled: boolean;
  readOnly: boolean;
  required: boolean;
}

export interface TextareaProps
  extends Omit<
    React.TextareaHTMLAttributes<HTMLTextAreaElement>,
    "onSubmit" | "value" | "defaultValue"
  > {
  ref?: React.Ref<HTMLTextAreaElement>;
  value?: string | number | readonly string[] | null;
  defaultValue?: string | number | readonly string[] | null;
  onValueChange?: (
    value: string,
    details: ChangeDetails<InputValueChangeReason>,
  ) => void;
  controller?: InputController;
  autoResize?: boolean;
  submitShortcut?: "enter" | "mod+enter";
  onSubmit?: (value: string, details: TextareaSubmitDetails) => void;
  render?: PartRender<TextareaStateProps>;
}

/**
 * Textarea — wraps the vendor textarea part (same text-field idiom as
 * Input: `onValueChange` with details, a shared `createInputController`
 * from `./input`, optional auto-resize and submit shortcut). The vendor
 * renders `data-slot="textarea"`.
 */
function Textarea({
  className,
  value,
  defaultValue,
  onValueChange,
  controller,
  autoResize,
  submitShortcut,
  onSubmit,
  render,
  ...props
}: TextareaProps) {
  return (
    <TextareaPrimitive
      value={value == null ? undefined : String(value)}
      defaultValue={defaultValue == null ? undefined : String(defaultValue)}
      onValueChange={onValueChange}
      controller={controller}
      autoResize={autoResize}
      submitShortcut={submitShortcut}
      onSubmit={onSubmit}
      render={render}
      className={cn(
        "border-[var(--sat-layout-border)] aria-invalid:ring-[var(--sat-state-danger)]/20 aria-invalid:border-[var(--sat-state-danger)] disabled:bg-[var(--sat-surface-3)]/50 rounded-[var(--sat-radius-md)] border bg-transparent px-2.5 py-2 sat-type-default text-[var(--sat-text-primary)] transition-colors aria-invalid:ring-3 placeholder:text-[var(--sat-text-muted)] flex field-sizing-content min-h-16 w-full outline-hidden disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
