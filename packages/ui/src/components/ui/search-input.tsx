import * as React from "react";
import { Icon } from "@workspace/ui/components/icons";
import { Input } from "@workspace/ui/components/ui/input";
import { InputClearButton } from "@workspace/ui/components/ui/input-clear-button";
import { cn } from "@workspace/ui/lib/utils";

export interface SearchInputProps extends React.ComponentProps<"input"> {
  /** Called when the in-field clear/close button is clicked. */
  onClear?: () => void;
  /** Accessible label for the clear button (defaults to `"Clear search"`). */
  clearLabel?: string;
  /** Force showing the clear button even when the value is empty (e.g. closeable search bars). */
  showClear?: boolean;
  /** Optional className for the outer wrapper div. */
  containerClassName?: string;
}

/**
 * Shared search input primitive with leading search glyph and in-field clear button,
 * matching the Quick Switcher / Command Palette input pattern.
 */
export function SearchInput({
  className,
  containerClassName,
  onClear,
  clearLabel = "Clear search",
  showClear,
  value,
  ...props
}: SearchInputProps) {
  const hasValue = typeof value === "string" && value.length > 0;
  const shouldShowClear = Boolean(onClear && (showClear ?? hasValue));

  return (
    <div className={cn("relative flex w-full items-center", containerClassName)}>
      <Icon
        name="search"
        size={13}
        className="pointer-events-none absolute left-2.5 text-[var(--sat-text-muted)]"
      />
      <Input
        value={value}
        className={cn(
          "h-7 w-full pl-7 sat-type-compact",
          shouldShowClear ? "pr-7" : "pr-2",
          className,
        )}
        {...props}
      />
      {shouldShowClear && onClear && (
        <InputClearButton
          size="sm"
          label={clearLabel}
          className="right-1.5"
          onClick={onClear}
        />
      )}
    </div>
  );
}
