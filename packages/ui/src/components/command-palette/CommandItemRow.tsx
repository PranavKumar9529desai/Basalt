import { Icon } from "@workspace/ui/components/icons";
import { memo, useEffect, useState } from "react";
import { Toggle } from "../ui/toggle";
import { cn } from "@workspace/ui/lib/utils";
import { HighlightedText } from "../palette-shell/HighlightedText";
import type { CommandItemProps } from "./types";

export interface CommandItemRowProps {
  command: CommandItemProps;
  isSelected: boolean;
  optionId: string;
  onSelect: () => void;
  onTogglePin?: () => void;
}

/** Highlight indices are re-created per filter pass; compare them by value. */
function sameIndices(
  a: readonly number[] | undefined,
  b: readonly number[] | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export interface SplitCommandName {
  prefix: string | null;
  remainder: string;
  separatorStart: number;
  remainderStart: number;
}

/** Split a grouped command name at the first `": "` for prefix/remainder rendering. */
export function splitCommandName(name: string): SplitCommandName {
  const separatorStart = name.indexOf(": ");
  if (separatorStart <= 0) {
    return { prefix: null, remainder: name, separatorStart: -1, remainderStart: 0 };
  }
  const remainderStart = separatorStart + 2;
  return {
    prefix: name.slice(0, separatorStart),
    remainder: name.slice(remainderStart),
    separatorStart,
    remainderStart,
  };
}

function splitIndices(
  indices: readonly number[] | undefined,
  split: SplitCommandName,
): { prefix?: number[]; remainder?: number[] } {
  if (!indices || split.prefix === null) return {};
  const prefix: number[] = [];
  const remainder: number[] = [];
  for (const index of indices) {
    if (index < split.separatorStart) {
      prefix.push(index);
    } else if (index >= split.remainderStart) {
      remainder.push(index - split.remainderStart);
    }
  }
  return { prefix, remainder };
}

/**
 * Handlers are fresh closures every pass (`() => onSelect(item)`), so identity
 * cannot gate the memo; the rendered fields can. A row whose command id is the
 * same resolves the same action even from an older closure.
 */
function sameRow(
  prev: CommandItemRowProps,
  next: CommandItemRowProps,
): boolean {
  return (
    prev.isSelected === next.isSelected &&
    prev.optionId === next.optionId &&
    prev.command.id === next.command.id &&
    prev.command.name === next.command.name &&
    prev.command.badge === next.command.badge &&
    prev.command.category === next.command.category &&
    prev.command.shortcut === next.command.shortcut &&
    prev.command.isPinned === next.command.isPinned &&
    Boolean(prev.onTogglePin) === Boolean(next.onTogglePin) &&
    sameIndices(prev.command.indices, next.command.indices)
  );
}

export const CommandItemRow = memo(function CommandItemRow({
  command,
  isSelected,
  optionId,
  onSelect,
  onTogglePin,
}: CommandItemRowProps) {
  const [localPinned, setLocalPinned] = useState(command.isPinned);

  useEffect(() => {
    setLocalPinned(command.isPinned);
  }, [command.isPinned]);

  const isPinned = Boolean(localPinned);
  const split = splitCommandName(command.name);
  const matched = splitIndices(command.indices, split);

  return (
    <div
      id={optionId}
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized command row; the palette input owns focus
      role="option"
      tabIndex={-1}
      aria-selected={isSelected}
      data-pinned={isPinned ? "true" : undefined}
      className={cn(
        "group min-w-0 w-full flex items-center justify-between px-3 py-2 text-left rounded-md transition-colors cursor-pointer select-none",
        isSelected &&
          "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] font-medium",
      )}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key === "Enter") onSelect();
      }}
    >
      <span className="flex min-w-0 items-center gap-3">
        {command.icon && (
          <span className="flex h-4 w-4 shrink-0 items-center opacity-70">
            {command.icon}
          </span>
        )}
        <span className="truncate text-[var(--sat-text-primary)]">
          {split.prefix !== null ? (
            <>
              <span className="text-[var(--sat-text-muted)]">
                <HighlightedText
                  text={split.prefix}
                  indices={matched.prefix}
                  indexUnit="utf16"
                />
              </span>
              <span className="text-[var(--sat-text-muted)]">: </span>
              <HighlightedText
                text={split.remainder}
                indices={matched.remainder}
                indexUnit="utf16"
              />
            </>
          ) : (
            <HighlightedText
              text={command.name}
              indices={command.indices}
              indexUnit="utf16"
            />
          )}
        </span>
        {command.badge && (
          <span
            className="shrink-0 rounded-sm border px-1 py-px sat-type-micro font-medium uppercase leading-none tracking-wide"
            style={{
              color: "var(--sat-accent-primary)",
              borderColor:
                "color-mix(in srgb, var(--sat-accent-fill) 32%, transparent)",
              backgroundColor:
                "color-mix(in srgb, var(--sat-accent-fill) 10%, transparent)",
            }}
          >
            {command.badge}
          </span>
        )}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {command.category && (
          <span className="sat-type-label font-sans text-[var(--sat-text-muted)] truncate max-w-[200px]">
            {command.category}
          </span>
        )}
        {command.shortcut && (
          <kbd className="sat-type-micro font-sans text-[var(--sat-text-muted)]">
            {command.shortcut}
          </kbd>
        )}
        {isPinned && !onTogglePin && (
          <Icon
            name="bookmark"
            size={14}
            className="size-3.5 text-[var(--sat-accent-primary)]"
            fill="currentColor"
            aria-label="Pinned"
          />
        )}
        {isSelected && (
          <kbd className="sat-type-micro font-sans text-[var(--sat-text-muted)]">
            ↵
          </kbd>
        )}
        {onTogglePin && (
          <Toggle
            size="icon-xs"
            aria-label={`Pin ${command.name}`}
            pressed={isPinned}
            className={cn(
              "h-6 w-6 p-0 border-0 bg-transparent transition-all duration-150 shrink-0 cursor-pointer focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--sat-accent-primary)] focus-visible:opacity-100 data-[pressed]:bg-transparent data-[pressed]:border-transparent",
              isPinned
                ? "opacity-100 text-[var(--sat-accent-primary)] data-[pressed]:text-[var(--sat-accent-primary)] hover:bg-[var(--sat-surface-4)]"
                : isSelected
                  ? "opacity-60 hover:opacity-100 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-4)]"
                  : "opacity-0 group-hover:opacity-60 hover:!opacity-100 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-4)]",
            )}
            onClick={(event) => event.stopPropagation()}
            onPressedChange={() => {
              setLocalPinned((prev) => !prev);
              onTogglePin();
            }}
          >
            <Icon
              name="bookmark"
              size={14}
              className="size-3.5"
              fill={isPinned ? "currentColor" : "none"}
              aria-hidden="true"
            />
          </Toggle>
        )}
      </span>
    </div>
  );
}, sameRow);
