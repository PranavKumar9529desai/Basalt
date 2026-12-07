/* eslint-disable jsx-a11y/prefer-tag-over-role -- custom autocomplete listbox anchored to filter input */
import { useEffect, useId, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { cn } from "@workspace/ui/lib/utils";
import { useViewServices } from "@workspace/views";
import {
  getFilterValueSuggestions,
  type FilterValueSuggestion,
} from "../lib/filterSuggestions";
import type { BaseResult } from "../types";

export interface FilterValueInputProps {
  property: string;
  operator: string;
  value: string;
  result: BaseResult | null;
  onChange: (value: string) => void;
  onCommit: (value: string) => void;
}

export function FilterValueInput({
  property,
  operator,
  value,
  result,
  onChange,
  onCommit,
}: FilterValueInputProps) {
  const services = useViewServices();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<FilterValueSuggestion[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const vaultFolders = services.listFolders?.();
    void getFilterValueSuggestions({
      property,
      operator,
      query: value,
      result,
      vaultFolders,
    }).then((items) => {
      if (cancelled) return;
      setSuggestions(items);
      setActiveIndex(0);
    });
    return () => {
      cancelled = true;
    };
  }, [open, property, operator, value, result, services]);

  const selectSuggestion = (item: FilterValueSuggestion) => {
    setOpen(false);
    onCommit(item.value);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!open || suggestions.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (event.key === "Enter") {
      const picked = suggestions[activeIndex];
      if (picked) {
        event.preventDefault();
        selectSuggestion(picked);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  return (
    <div className="relative min-w-20 flex-1">
      <Input
        role="combobox"
        aria-label="Filter value"
        aria-expanded={open && suggestions.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        value={value}
        placeholder="Value…"
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          setOpen(true);
          onChange(event.target.value);
        }}
        onKeyDown={handleKeyDown}
        className="h-7 w-full sat-type-compact"
      />
      {open && suggestions.length > 0 && (
        <div
          id={listId}
          role="listbox"
          aria-label="Filter value suggestions"
          className="absolute top-full left-0 z-50 mt-1 flex max-h-48 min-w-full w-max max-w-64 flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-1 shadow-md"
        >
          {suggestions.map((item, idx) => (
            <Button
              key={item.value}
              type="button"
              role="option"
              variant="ghost"
              size="xs"
              tabIndex={-1}
              aria-selected={idx === activeIndex}
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActiveIndex(idx)}
              onClick={() => selectSuggestion(item)}
              className={cn(
                "h-6 w-full justify-start gap-1.5 px-2 sat-type-compact font-normal",
                idx === activeIndex && "bg-[var(--sat-surface-3)]",
              )}
            >
              {item.icon && (
                <Icon
                  name={item.icon}
                  size={12}
                  className="shrink-0 text-[var(--sat-text-muted)]"
                />
              )}
              <span className="truncate">{item.label}</span>
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
