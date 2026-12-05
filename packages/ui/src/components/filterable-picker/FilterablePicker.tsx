/* eslint-disable jsx-a11y/prefer-tag-over-role -- custom styled listbox/option rows with icons and truncation have no native select/option equivalent */
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { cn } from "../../lib/utils";
import { Icon } from "../icons";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import type { FilterablePickerProps, PickerOption } from "./types";

const DEFAULT_FILTER_THRESHOLD = 8;

/**
 * Bounded, keyboard-navigable, optionally filterable option list.
 * Designed to sit inside `PopoverContent` or `DropdownMenuSubContent` without
 * stretching to viewport height.
 */
export function FilterablePicker({
  options,
  onSelect,
  emptyMessage = "No matching items",
  searchPlaceholder = "Filter…",
  listLabel = "Options",
  filterThreshold = DEFAULT_FILTER_THRESHOLD,
  maxHeightClassName = "max-h-64",
  autoFocus = true,
  onEscape,
  onArrowLeft,
  className,
}: FilterablePickerProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const showSearch = options.length > filterThreshold;

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return options;
    return options.filter((option) => {
      const haystack = option.keywords
        ? `${option.label} ${option.keywords}`.toLowerCase()
        : option.label.toLowerCase();
      return haystack.includes(normalized);
    });
  }, [options, query]);

  const clampedIndex =
    filtered.length === 0 ? -1 : Math.min(activeIndex, filtered.length - 1);

  useEffect(() => {
    if (!autoFocus) return;
    const timer = setTimeout(() => {
      if (showSearch) {
        inputRef.current?.focus();
      } else {
        listRef.current?.focus();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [autoFocus, showSearch]);

  useEffect(() => {
    if (clampedIndex < 0) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-picker-index="${clampedIndex}"]`,
    );
    activeEl?.scrollIntoView?.({ block: "nearest" });
  }, [clampedIndex]);

  const selectOption = (option: PickerOption) => {
    onSelect(option);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      if (filtered.length > 0) {
        setActiveIndex((prev) => (Math.min(prev, filtered.length - 1) + 1) % filtered.length);
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      if (filtered.length > 0) {
        setActiveIndex(
          (prev) => (Math.min(prev, filtered.length - 1) - 1 + filtered.length) % filtered.length,
        );
      }
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      event.stopPropagation();
      if (filtered.length > 0) setActiveIndex(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      if (filtered.length > 0) setActiveIndex(filtered.length - 1);
      return;
    }
    if (event.key === "Enter" || (event.key === " " && !showSearch)) {
      if (clampedIndex >= 0 && filtered[clampedIndex]) {
        event.preventDefault();
        event.stopPropagation();
        selectOption(filtered[clampedIndex]);
      }
      return;
    }
    if (event.key === "Escape") {
      if (query) {
        event.preventDefault();
        event.stopPropagation();
        setQuery("");
        setActiveIndex(0);
      } else if (onEscape) {
        event.preventDefault();
        event.stopPropagation();
        onEscape();
      }
      return;
    }
    // Let ArrowLeft bubble unless caller handles it (e.g., drill-down back).
    if (event.key === "ArrowLeft") {
      if (onArrowLeft) {
        event.preventDefault();
        event.stopPropagation();
        onArrowLeft();
      }
      return;
    }
    event.stopPropagation();
  };

  return (
    <div
      data-filterable-picker="true"
      className={cn("flex w-64 max-w-[calc(100vw-2rem)] flex-col gap-1", className)}
    >
      {showSearch && (
        <div className="px-0.5 pt-0.5">
          <Input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            aria-controls={listId}
            aria-activedescendant={
              clampedIndex >= 0 ? `${listId}-option-${clampedIndex}` : undefined
            }
            className="h-7 sat-type-compact"
          />
        </div>
      )}

      <div
        ref={listRef}
        id={listId}
        role="listbox"
        tabIndex={showSearch ? -1 : 0}
        aria-label={listLabel}
        onKeyDown={handleKeyDown}
        data-filterable-picker-list="true"
        className={cn(
          "flex flex-col gap-0.5 overflow-x-hidden overflow-y-auto overscroll-contain outline-hidden",
          maxHeightClassName,
        )}
      >
        {filtered.length === 0 ? (
          <div className="px-2 py-3 text-center sat-type-compact text-[var(--sat-text-muted)]">
            {emptyMessage}
          </div>
        ) : (
          filtered.map((option, index) => {
            const isActive = index === clampedIndex;
            return (
              <Button
                key={option.id}
                id={`${listId}-option-${index}`}
                type="button"
                role="option"
                variant="ghost"
                tabIndex={-1}
                aria-selected={isActive}
                data-picker-index={index}
                data-active={isActive ? "true" : undefined}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectOption(option)}
                className={cn(
                  "h-auto min-h-7 w-full items-start justify-start gap-2 rounded-[var(--sat-radius-sm)] px-2 py-1 text-left whitespace-normal sat-type-body font-normal text-[var(--sat-text-primary)]",
                  isActive && "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]",
                )}
              >
                {option.icon && (
                  <Icon
                    name={option.icon}
                    size={14}
                    className="mt-0.5 shrink-0 text-[var(--sat-text-muted)]"
                  />
                )}
                <span className="min-w-0 flex-1 break-words">{option.label}</span>
              </Button>
            );
          })
        )}
      </div>
    </div>
  );
}
