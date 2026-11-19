import {
  IconArrowDown,
  IconArrowUp,
  IconCornerDownLeft,
} from "@tabler/icons-react";
import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import { Input } from "@workspace/ui/components/ui/input";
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
          "p-0 overflow-hidden bg-[var(--sat-surface-1)] top-[80px] translate-y-0 border border-[var(--sat-layout-border)] shadow-2xl backdrop-blur-md max-w-[80vw] max-h-[70vh]",
          maxWidth,
        )}
        showCloseButton={false}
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
  isLoading?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  inputProps?: React.InputHTMLAttributes<HTMLInputElement>;
  /** Leading glyph inside the field (the modal's search icon). */
  leadingIcon?: React.ReactNode;
  /** Persistent right-aligned metadata (e.g. hit count), before the spinner. */
  trailing?: React.ReactNode;
  /** Trailing element after the loading spinner (e.g. PaletteCloseButton). */
  rightAccessory?: React.ReactNode;
  /** Large raises the header to 64px and the query to the display role. */
  size?: "default" | "large";
}

export function PaletteShellHeader({
  value,
  onChange,
  onKeyDown,
  placeholder = "Search…",
  isLoading = false,
  inputRef,
  inputProps,
  leadingIcon,
  trailing,
  rightAccessory,
  size = "default",
}: PaletteShellHeaderProps) {
  const controlled =
    value !== undefined && onChange !== undefined ? { value, onChange } : {};
  const large = size === "large";
  return (
    <div
      className={cn(
        "flex items-center w-full pr-4 border-b border-[var(--sat-layout-border)]",
        large && "h-16",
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
        className={cn(
          commandInputClassName,
          large && "h-16 sat-type-display",
          leadingIcon ? "px-3" : "px-4",
        )}
      />
      {trailing}
      {isLoading && (
        <Spinner size="sm" className="border-muted-foreground border-t-primary" />
      )}
      {rightAccessory}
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
        <IconArrowUp size={10} />
        <IconArrowDown size={10} />
      </span>
    ),
    label: "to navigate",
  },
  { icon: <IconCornerDownLeft size={10} />, label: "to open" },
  {
    icon: <span className="px-1 py-0.5 rounded sat-type-micro uppercase">esc</span>,
    label: "to dismiss",
  },
];

export function PaletteShellFooter({
  hints = DEFAULT_HINTS,
}: PaletteShellFooterProps) {
  return (
    <div className="flex justify-center items-center gap-6 px-4 py-2.5 w-full border-t border-[var(--sat-layout-border)]">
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
