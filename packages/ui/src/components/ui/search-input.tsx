import * as React from "react";
import { Icon } from "@workspace/ui/components/icons";
import {
  Input,
  InputClear,
  InputGroup,
  type InputValueChangeReason,
} from "@workspace/ui/components/ui/input";
import { InputClearButton, InputClearGlyph } from "@workspace/ui/components/ui/input-clear-button";
import { deriveSearchLabel } from "../../lib/search-label";
import { cn } from "@workspace/ui/lib/utils";
import type { ChangeDetails } from "./popup-placement";

export interface SearchInputProps
  extends Omit<React.ComponentProps<"input">, "type" | "size"> {
  /** Forwarded to the inner input so callers can refocus or read selection. */
  ref?: React.Ref<HTMLInputElement>;
  /** Called after the in-field clear empties the input and returns focus. */
  onClear?: () => void;
  /** Accessible label for the clear button (defaults to `"Clear search"`). */
  clearLabel?: string;
  /**
   * Force a clear affordance while the input is empty (closeable search bars).
   * With a value the vendor clear shows; without one a fallback disc renders.
   */
  showClear?: boolean;
  /** Called for Escape only while the input is empty; filled Escape clears. */
  onEscape?: () => void;
  /** Field height; defaults to the compact `sm` used by search bars. */
  size?: "sm" | "default" | "lg";
  /** Leading search glyph, hidden from the tab order. Defaults to true. */
  leadingIcon?: boolean;
  /** Accessible name; explicit native `aria-label` wins, a placeholder is derived from. */
  ariaLabel?: string;
  /** Optional className for the outer wrapper div. */
  containerClassName?: string;
  /** Optional className for the grouped field (e.g. height). Chrome-less by default. */
  groupClassName?: string;
}

const ICON_LEFT = {
  sm: "left-2.5",
  default: "left-3",
  lg: "left-3",
} as const;

/**
 * Shared search field: leading search glyph, a vendor clear that empties the
 * value and returns focus, and an optional empty-state close affordance.
 *
 * Callers get the same keyboard idiom everywhere: Escape in a filled field
 * clears it, Escape in an empty field reports through `onEscape` without
 * cancelling the event; the clear button sits outside the tab order.
 */
export function SearchInput({
  className,
  containerClassName,
  groupClassName,
  onClear,
  clearLabel = "Clear search",
  showClear = false,
  onEscape,
  size = "sm",
  leadingIcon = true,
  ariaLabel,
  value,
  onKeyDown,
  placeholder,
  ...props
}: SearchInputProps) {
  const hasValue = typeof value === "string" && value.length > 0;
  const showFallbackClear = Boolean(onClear && showClear && !hasValue);
  const { ref: forwardedRef, ...inputProps } = props;
  const labelledBy = inputProps["aria-labelledby"];
  const nativeLabel = inputProps["aria-label"];
  const ariaInvalid = inputProps["aria-invalid"];
  delete inputProps["aria-labelledby"];
  delete inputProps["aria-label"];
  delete inputProps["aria-invalid"];
  const resolvedLabel = labelledBy
    ? undefined
    : nativeLabel ?? ariaLabel ?? deriveSearchLabel(placeholder);

  const handleValueChange = React.useCallback(
    (nextValue: string, details: ChangeDetails<InputValueChangeReason>) => {
      // Vendor clear already emptied the field and returned focus; report
      // after the input event, once value state has settled.
      if (details.reason === "clear-press" && nextValue === "" && onClear) {
        queueMicrotask(onClear);
      }
    },
    [onClear],
  );

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        const empty =
          typeof value === "string"
            ? value.length === 0
            : event.currentTarget.value.length === 0;
        if (empty) onEscape?.();
      }
      onKeyDown?.(event);
    },
    [onEscape, onKeyDown, value],
  );

  return (
    <div className={cn("relative flex w-full items-center", containerClassName)}>
      <InputGroup size={size} chrome="none" className={groupClassName}>
        {leadingIcon && (
          <Icon
            name="search"
            size={size === "sm" ? 13 : 14}
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute text-[var(--sat-text-muted)]",
              ICON_LEFT[size],
            )}
          />
        )}
        <Input
          ref={forwardedRef}
          value={value}
          placeholder={placeholder}
          aria-label={resolvedLabel}
          aria-labelledby={labelledBy}
          aria-invalid={ariaInvalid}
          onValueChange={handleValueChange}
          className={cn(
            "sat-type-compact",
            leadingIcon ? (size === "sm" ? "pl-7" : "pl-8") : "pl-2",
            onClear ? "pr-7" : "pr-2",
            className,
          )}
          onKeyDown={handleKeyDown}
          {...inputProps}
        />
        {onClear && (
          <InputClear aria-label={clearLabel} className="mr-1.5">
            <InputClearGlyph />
          </InputClear>
        )}
      </InputGroup>
      {showFallbackClear && onClear && (
        <InputClearButton
          label={clearLabel}
          className="right-1.5"
          onClick={onClear}
        />
      )}
    </div>
  );
}
