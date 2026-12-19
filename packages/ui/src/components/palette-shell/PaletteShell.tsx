import { Icon } from "@workspace/ui/components/icons";
import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { InputClearButton } from "@workspace/ui/components/ui/input-clear-button";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import { Input } from "@workspace/ui/components/ui/input";
import { deriveSearchLabel } from "@workspace/ui/lib/search-label";
import { cn } from "@workspace/ui/lib/utils";
import React, { useCallback, useEffect, useRef } from "react";

export const commandInputClassName =
  "bg-transparent dark:bg-transparent flex-1 w-full sat-type-title h-10 rounded-none border-0 border-none outline-hidden focus:ring-0 focus:outline-hidden focus-visible:ring-0 focus-visible:border-transparent shadow-none disabled:cursor-not-allowed disabled:opacity-50 placeholder:text-[var(--sat-text-muted)]";

const DRAG_THRESHOLD = 10;

interface FocusSnapshot {
  element: HTMLElement;
  selectionStart?: number | null;
  selectionEnd?: number | null;
  selectionDirection?: "forward" | "backward" | "none" | null;
}

function captureFocus(element: Element | null): FocusSnapshot | null {
  if (!(element instanceof HTMLElement) || element === document.body) {
    return null;
  }
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
  ) {
    return {
      element,
      selectionStart: element.selectionStart,
      selectionEnd: element.selectionEnd,
      selectionDirection: element.selectionDirection,
    };
  }
  return { element };
}

function restoreFocus(snapshot: FocusSnapshot): void {
  if (!snapshot.element.isConnected) return;
  snapshot.element.focus({ preventScroll: true });
  if (
    (snapshot.element instanceof HTMLInputElement ||
      snapshot.element instanceof HTMLTextAreaElement) &&
    snapshot.selectionStart != null &&
    snapshot.selectionEnd != null
  ) {
    try {
      snapshot.element.setSelectionRange(
        snapshot.selectionStart,
        snapshot.selectionEnd,
        snapshot.selectionDirection ?? undefined,
      );
    } catch {
      // Some input types (email/number) reject selection ranges.
    }
  }
}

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
  const shellRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<FocusSnapshot | null>(null);
  const wasOpenRef = useRef(open);
  const dragRef = useRef({
    down: false,
    moved: false,
    x: 0,
    y: 0,
  });

  // Track the active element and its text selection while the prompt is
  // closed, so closing restores the exact pre-prompt caret.
  useEffect(() => {
    if (open) return;
    const capture = (event: FocusEvent) => {
      const next = captureFocus(event.target as Element | null);
      if (next) previousFocusRef.current = next;
    };
    document.addEventListener("focusin", capture, true);
    if (!previousFocusRef.current) {
      const current = captureFocus(document.activeElement);
      if (current) previousFocusRef.current = current;
    }
    return () => document.removeEventListener("focusin", capture, true);
  }, [open]);

  // Capture the active element and its live caret/selection synchronously on
  // the render that opens the shell, before any dialog focus effect moves it.
  if (open && !wasOpenRef.current) {
    wasOpenRef.current = true;
    const current = captureFocus(document.activeElement);
    if (current) previousFocusRef.current = current;
  }

  useEffect(() => {
    if (wasOpenRef.current && !open) {
      const snapshot = previousFocusRef.current;
      if (snapshot) restoreFocus(snapshot);
      previousFocusRef.current = null;
    }
    wasOpenRef.current = open;
  }, [open]);

  // The prompt input receives focus when the shell opens.
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => {
      const root = shellRef.current;
      if (!root) return;
      const input = root.querySelector<HTMLElement>(
        '[role="combobox"], input:not([type="hidden"]), textarea',
      );
      input?.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(timer);
  }, [open]);

  // A backdrop drag is tracked from the initial outside pointerdown so a
  // selection drag past the threshold does not become a dismissal click.
  useEffect(() => {
    if (!open) {
      dragRef.current = { down: false, moved: false, x: 0, y: 0 };
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.('[data-slot="dialog-content"]')) return;
      dragRef.current = {
        down: true,
        moved: false,
        x: event.clientX,
        y: event.clientY,
      };
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!dragRef.current.down) return;
      if (
        Math.hypot(
          event.clientX - dragRef.current.x,
          event.clientY - dragRef.current.y,
        ) > DRAG_THRESHOLD
      ) {
        dragRef.current.moved = true;
      }
    };
    const onPointerUp = () => {
      dragRef.current.down = false;
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerUp, true);
    };
  }, [open]);

  const handleOpenChange = useCallback(
    (next: boolean, details?: { reason?: string }) => {
      if (!next && details?.reason === "outside-press" && dragRef.current.moved) {
        dragRef.current = { down: false, moved: false, x: 0, y: 0 };
        return;
      }
      dragRef.current = { down: false, moved: false, x: 0, y: 0 };
      onOpenChange(next);
    },
    [onOpenChange],
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        data-palette=""
        className={cn(
          "p-0 gap-0 overflow-hidden bg-[var(--sat-surface-1)] top-[min(5rem,10vh)] translate-y-0 border border-[var(--sat-layout-border)] shadow-2xl backdrop-blur-md max-w-[80vw] max-h-[min(70vh,calc(100dvh-2rem))]",
          maxWidth,
        )}
        showCloseButton={false}
        overlayClassName="palette-scrim"
      >
        <div
          ref={shellRef}
          className="flex min-h-0 max-h-[inherit] w-full flex-col overflow-hidden"
        >
          {children}
        </div>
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
  /** Listbox id controlled by this combobox, wiring the shared ARIA contract. */
  listboxId?: string;
  /** Whether the controlled listbox currently has rows. */
  expanded?: boolean;
  /** Current selected option id for aria-activedescendant. */
  activeDescendant?: string;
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
  listboxId,
  expanded,
  activeDescendant,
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
  const comboboxProps: React.InputHTMLAttributes<HTMLInputElement> = listboxId
    ? {
        role: "combobox",
        "aria-expanded": expanded ?? false,
        "aria-controls": listboxId,
        "aria-activedescendant": activeDescendant,
        "aria-autocomplete": "list",
      }
    : {};
  return (
    <div
      className={cn(
        "relative flex shrink-0 items-center w-full",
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
        {...comboboxProps}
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
    <div className="flex shrink-0 flex-wrap justify-center items-center gap-x-6 gap-y-1 px-4 py-2.5 w-full">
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
