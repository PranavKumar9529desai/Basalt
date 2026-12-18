/* eslint-disable jsx-a11y/prefer-tag-over-role -- ADR-099 renders steps in a
   non-modal listbox anchored to the editor; cells are plain markup and the
   keyboard model lives in the overlay's isolated keybinding scope. */
import { cn } from "@workspace/ui/lib/utils";
import type { ComposerOption } from "@workspace/editor";
import type { KeyboardEventHandler, Ref } from "react";

/**
 * Generic grid step body (ADR-0141): a rectangular cell grid driven entirely
 * by step data — column count, cell options, highlighted index. The table
 * size picker is one instantiation; this view imports nothing table-specific.
 */
export function ComposerGrid({
  options,
  columns,
  highlight,
  onHover,
  onPick,
  containerRef,
  onKeyDown,
  tabIndex,
}: {
  options: readonly ComposerOption[];
  columns: number;
  highlight: number;
  onHover: (index: number) => void;
  onPick: (value: string) => void;
  containerRef?: Ref<HTMLDivElement>;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  tabIndex?: number;
}) {
  const selectedRow = Math.floor(highlight / columns);
  const selectedColumn = highlight % columns;
  return (
    <div className="px-2 pt-1 pb-2">
      <div
        ref={containerRef}
        role="listbox"
        aria-label="Table size"
        aria-multiselectable="true"
        tabIndex={tabIndex}
        onKeyDown={onKeyDown}
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${columns}, 28px)` }}
      >
        {options.map((option, index) => {
          const row = Math.floor(index / columns);
          const column = index % columns;
          const isInSelection = row <= selectedRow && column <= selectedColumn;
          return (
            <div
              key={option.id}
              role="option"
              tabIndex={-1}
              aria-selected={isInSelection}
              aria-label={option.label}
              className={cn(
                "h-7 w-7 cursor-pointer rounded-none border border-[var(--sat-layout-border)]",
                isInSelection && "bg-[var(--sat-editor-selection)]",
                index === highlight && "bg-[var(--sat-editor-accent)]",
              )}
              onMouseEnter={() => onHover(index)}
              onClick={() => onPick(option.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter") onPick(option.id);
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
