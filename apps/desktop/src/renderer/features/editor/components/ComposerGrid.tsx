/* eslint-disable jsx-a11y/prefer-tag-over-role -- ADR-099 renders steps in a
   non-modal listbox anchored to the editor; cells are plain markup and the
   keyboard model lives in the overlay's isolated keybinding scope. */
import { cn } from "@workspace/ui/lib/utils";
import type { ComposerOption } from "@workspace/editor";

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
}: {
  options: readonly ComposerOption[];
  columns: number;
  highlight: number;
  onHover: (index: number) => void;
  onPick: (value: string) => void;
}) {
  const selected = options[highlight];
  return (
    <div className="px-2 pt-1 pb-2">
      <div
        role="listbox"
        aria-label={selected?.label}
        className="grid gap-1"
        style={{ gridTemplateColumns: `repeat(${columns}, 28px)` }}
      >
        {options.map((option, index) => (
          <div
            key={option.id}
            role="option"
            tabIndex={-1}
            aria-selected={index === highlight}
            aria-label={option.label}
            className={cn(
              "h-7 w-7 cursor-pointer rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)]",
              index <= highlight &&
                "border-[var(--sat-editor-accent)] bg-[var(--sat-editor-popover-active-bg)]",
              index === highlight && "bg-[var(--sat-editor-accent)]",
            )}
            onMouseEnter={() => onHover(index)}
            onClick={() => onPick(option.id)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onPick(option.id);
            }}
          />
        ))}
      </div>
      {selected && (
        <div className="sat-type-compact pt-2 text-center font-medium text-[var(--sat-text-primary)]">
          {selected.label}
        </div>
      )}
    </div>
  );
}
