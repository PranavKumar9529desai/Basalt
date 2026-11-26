import { useEffect, useRef } from "react";
import { Icon } from "./icons";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface PaneFilterInputProps {
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
  placeholder?: string;
  ariaLabel?: string;
}

/**
 * Collapsible dock-pane filter input. Auto-focuses when opened, clears on `×`,
 * and dismisses on `Escape`.
 */
export function PaneFilterInput({
  value,
  onChange,
  onClose,
  placeholder = "Filter…",
  ariaLabel = "Filter",
}: PaneFilterInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const handleClear = () => {
    if (value) {
      onChange("");
      inputRef.current?.focus();
      return;
    }
    onClose();
  };

  return (
    <div className="relative flex items-center">
      <Icon
        name="search"
        size={12}
        className="pointer-events-none absolute left-2 text-[var(--sat-text-muted)]"
      />
      <Input
        ref={inputRef}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="h-7 w-full rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] py-0 pl-6 pr-6 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus:border-[var(--sat-accent-primary)] focus:outline-hidden"
      />
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={handleClear}
          aria-label="Clear filter"
          className="absolute right-1 size-5 rounded-full text-[var(--sat-text-muted)] hover:bg-[var(--sat-surface-3)] hover:text-[var(--sat-text-primary)]"
        >
          <Icon name="x" size={11} />
        </Button>
      )}
    </div>
  );
}
