/* eslint-disable jsx-a11y/prefer-tag-over-role -- custom autocomplete listbox anchored to filter input */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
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

interface FloatingCoords {
  top: number;
  left: number;
  minWidth: number;
  maxHeight: number;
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
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<FilterValueSuggestion[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<FloatingCoords | null>(null);

  const updatePosition = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const padding = 12;
    const gap = 4;
    const availableBelow = Math.max(120, window.innerHeight - rect.bottom - gap - padding);
    setCoords({
      top: rect.bottom + gap,
      left: Math.min(rect.left, Math.max(padding, window.innerWidth - 260 - padding)),
      minWidth: Math.max(180, rect.width),
      maxHeight: Math.min(220, availableBelow),
    });
  }, []);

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

  useLayoutEffect(() => {
    if (!open || suggestions.length === 0) return;
    updatePosition();
    const onScrollOrResize = () => updatePosition();
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open, suggestions.length, updatePosition]);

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

  const showDropdown = open && suggestions.length > 0 && coords !== null;

  return (
    <div className="min-w-20 flex-1">
      <Input
        ref={inputRef}
        role="combobox"
        aria-label="Filter value"
        aria-expanded={open && suggestions.length > 0}
        aria-controls={listId}
        aria-autocomplete="list"
        value={value}
        placeholder="Value…"
        onFocus={() => {
          updatePosition();
          setOpen(true);
        }}
        onClick={() => {
          updatePosition();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onChange={(event) => {
          updatePosition();
          setOpen(true);
          onChange(event.target.value);
        }}
        onKeyDown={handleKeyDown}
        className="h-7 w-full sat-type-compact"
      />
      {showDropdown &&
        createPortal(
          <div
            id={listId}
            role="listbox"
            aria-label="Filter value suggestions"
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              minWidth: coords.minWidth,
              maxHeight: coords.maxHeight,
            }}
            className="z-[60] flex w-max max-w-72 flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-1 shadow-md"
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
          </div>,
          document.body,
        )}
    </div>
  );
}
