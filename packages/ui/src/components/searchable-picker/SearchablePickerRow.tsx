/* eslint-disable jsx-a11y/prefer-tag-over-role -- custom styled listbox/option rows with icons, checkboxes, drag handles, and drill-down have no native select/option equivalent */
import type { PointerEvent as ReactPointerEvent } from "react";
import { cn } from "../../lib/utils";
import { Icon } from "../icons";
import { Button } from "../ui/button";
import type { SearchablePickerMode, SearchablePickerOption } from "./types";

interface SearchablePickerRowProps {
  id: string;
  option: SearchablePickerOption;
  index: number;
  activeIndex?: number;
  mode: SearchablePickerMode;
  isHighlighted: boolean;
  isSelected: boolean;
  isDragging?: boolean;
  canReorder?: boolean;
  onHighlight: (index: number) => void;
  onActivate: (option: SearchablePickerOption) => void;
  onDrillDown?: (option: SearchablePickerOption) => void;
  onDragHandlePointerDown?: (
    event: ReactPointerEvent<HTMLButtonElement>,
    activeIndex: number,
  ) => void;
}

export function SearchablePickerRow({
  id,
  option,
  index,
  activeIndex,
  mode,
  isHighlighted,
  isSelected,
  isDragging = false,
  canReorder = false,
  onHighlight,
  onActivate,
  onDrillDown,
  onDragHandlePointerDown,
}: SearchablePickerRowProps) {
  const showDrillDown = Boolean(option.subView || option.hasSubView);
  const drillLabel = option.subView?.title ?? `Configure ${option.label}`;

  return (
    <div
      data-reflow-key={option.id}
      data-picker-active-index={activeIndex}
      onMouseEnter={() => onHighlight(index)}
      className={cn(
        "flex items-center gap-0.5 rounded-[var(--sat-radius-sm)]",
        isHighlighted && "bg-[var(--sat-surface-3)]",
        isDragging && "opacity-60",
      )}
    >
      {canReorder && activeIndex !== undefined && onDragHandlePointerDown && (
        <Button
          type="button"
          variant="ghost"
          tabIndex={-1}
          aria-label={`Reorder ${option.label}`}
          onPointerDown={(event) => onDragHandlePointerDown(event, activeIndex)}
          className="h-7 w-5 shrink-0 cursor-grab px-0 text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)] active:cursor-grabbing"
        >
          <Icon name="grip-vertical" size={12} />
        </Button>
      )}
      <Button
        id={id}
        type="button"
        role="option"
        variant="ghost"
        tabIndex={-1}
        disabled={option.disabled}
        aria-selected={isHighlighted}
        aria-checked={mode === "multi" ? isSelected : undefined}
        data-picker-index={index}
        onClick={() => onActivate(option)}
        className={cn(
          "h-7 min-w-0 flex-1 justify-start gap-2 rounded-[var(--sat-radius-sm)] px-2 sat-type-body font-normal text-[var(--sat-text-primary)] hover:bg-transparent",
          canReorder && "pl-0.5",
        )}
      >
        {mode === "multi" && (
          <span
            aria-hidden="true"
            className={cn(
              "flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors",
              isSelected
                ? "border-[var(--sat-accent-primary)] bg-[var(--sat-accent-primary)] text-[var(--sat-text-inverse)]"
                : "border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)]",
            )}
          >
            {isSelected && <Icon name="check" size={12} />}
          </span>
        )}
        {option.icon && (
          <Icon
            name={option.icon}
            size={14}
            className="shrink-0 text-[var(--sat-text-muted)]"
          />
        )}
        <span className="min-w-0 flex-1 truncate text-left">{option.label}</span>
        {option.trailingLabel && (
          <span className="shrink-0 sat-type-compact text-[var(--sat-text-muted)]">
            {option.trailingLabel}
          </span>
        )}
        {mode === "single" && isSelected && !showDrillDown && (
          <Icon
            name="check"
            size={14}
            className="shrink-0 text-[var(--sat-accent-primary)]"
          />
        )}
      </Button>
      {showDrillDown && onDrillDown && (
        <Button
          type="button"
          variant="ghost"
          tabIndex={-1}
          aria-label={drillLabel}
          onClick={(event) => {
            event.stopPropagation();
            onDrillDown(option);
          }}
          className="h-7 w-6 shrink-0 px-0 text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
        >
          <Icon name="chevron-right" size={14} />
        </Button>
      )}
    </div>
  );
}
