import { Icon } from "@workspace/ui/components/icons";
import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { InputClearButton } from "@workspace/ui/components/ui/input-clear-button";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import { Input } from "@workspace/ui/components/ui/input";
import { deriveSearchLabel } from "@workspace/ui/lib/search-label";
import { cn } from "@workspace/ui/lib/utils";
import React from "react";

export const commandInputClassName =
  "bg-transparent dark:bg-transparent flex-1 w-full sat-type-title h-10 rounded-none border-0 border-none outline-hidden focus:ring-0 focus:outline-hidden focus-visible:ring-0 focus-visible:border-transparent shadow-none disabled:cursor-not-allowed disabled:opacity-50 placeholder:text-[var(--sat-text-muted)]";
export interface PaletteShellProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Tailwind max-width class applied to DialogContent, e.g. "sm:max-w-[640px]" */
  maxWidth?: string;
  children: React.ReactNode;
}

export function PaletteShell({
  open,
  onOpenChange,
  maxWidth = "sm:max-w-[700px]",
  children,
}: PaletteShellProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-palette=""
        className={cn(
          "p-0 gap-0 overflow-hidden bg-[var(--sat-surface-1)] top-[80px] translate-y-0 border border-[var(--sat-layout-border)] shadow-2xl backdrop-blur-md max-w-[80vw] max-h-[70vh]",
          maxWidth,
        )}
        showCloseButton={false}
        overlayClassName="palette-scrim"
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}

export interface PaletteShellHeaderProps {
  /** Controlled value. Omit both this and `onChange` for an uncontrolled input. */
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  placeholder?: string;
  /** Accessible name for the search field; defaults to the label derived from the placeholder. */
  ariaLabel?: string;
  isLoading?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  inputProps?: React.InputHTMLAttributes<HTMLInputElement>;
  /** Leading glyph inside the field (the modal's search icon). */
  leadingIcon?: React.ReactNode;
  /** Persistent right-aligned metadata (e.g. hit count), before the spinner. */
  trailing?: React.ReactNode;
  /** Whether the field currently has text; controls clear vs close. */
  hasValue?: boolean;
  /** Clear the field. Rendered as the in-field × when text exists. */
  onClear?: () => void;
  /** Close the containing overlay. Rendered as the in-field × when empty. */
  onClose?: () => void;
}

export function PaletteShellHeader({
  value,
  onChange,
  onKeyDown,
  placeholder = "Search…",
  ariaLabel,
  isLoading = false,
  inputRef,
  inputProps,
  leadingIcon,
  trailing,
  hasValue,
  onClear,
  onClose,
}: PaletteShellHeaderProps) {
  const controlled =
    value !== undefined && onChange !== undefined ? { value, onChange } : {};
  // Naming precedence: inputProps aria-label > ariaLabel prop > placeholder-derived.
  // aria-labelledby names the field instead, so no aria-label is emitted then.
  const resolvedAriaLabel = inputProps?.["aria-labelledby"]
    ? undefined
    : (inputProps?.["aria-label"] ??
      ariaLabel ??
      deriveSearchLabel(inputProps?.placeholder ?? placeholder));
  const hasText = hasValue ?? (value ? value.length > 0 : false);
  const showClear = hasText ? onClear !== undefined : onClose !== undefined;
  return (
    <div
      className={cn(
        "relative flex items-center w-full",
        showClear ? "pr-12" : "pr-4",
      )}
    >
      {leadingIcon && (
        <span className="flex shrink-0 items-center pl-4 text-[var(--sat-text-muted)]">
          {leadingIcon}
        </span>
      )}
      <Input
        ref={inputRef}
        {...controlled}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        {...inputProps}
        aria-label={resolvedAriaLabel}
        className={cn(
          commandInputClassName,
          leadingIcon ? "px-3" : "px-4",
        )}
      />
      {trailing}
      {isLoading && (
        <Spinner size="sm" className="border-muted-foreground border-t-primary" />
      )}
      {showClear && (
        <InputClearButton
          size="md"
          label={hasText ? "Clear search" : "Close"}
          className="right-4"
          onClick={() => {
            if (hasText) onClear?.();
            else onClose?.();
          }}
        />
      )}
    </div>
  );
}

export interface PaletteShellFooterHint {
  icon: React.ReactNode;
  label: string;
}

export interface PaletteShellFooterProps {
  hints?: PaletteShellFooterHint[];
}

const DEFAULT_HINTS: PaletteShellFooterHint[] = [
  {
    icon: (
      <span className="flex items-center gap-0.5">
        <Icon name="arrow-up" size={10} />
        <Icon name="arrow-down" size={10} />
      </span>
    ),
    label: "to navigate",
  },
  { icon: <Icon name="corner-down-left" size={10} />, label: "to open" },
  {
    icon: <span className="px-1 py-0.5 rounded sat-type-micro uppercase">esc</span>,
    label: "to dismiss",
  },
];

export function PaletteShellFooter({
  hints = DEFAULT_HINTS,
}: PaletteShellFooterProps) {
  return (
    <div className="flex justify-center items-center gap-6 px-4 py-2.5 w-full">
      {hints.map((h, index) => (
        <div
          key={h.label || `hint-${index}`}
          className="flex items-center gap-1.5 sat-type-micro text-muted-foreground font-medium"
        >
          {h.icon}
          {h.label ? <span>{h.label}</span> : null}
        </div>
      ))}
    </div>
  );
}
