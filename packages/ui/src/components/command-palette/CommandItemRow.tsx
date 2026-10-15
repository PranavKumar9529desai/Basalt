import { IconPin, IconPinFilled } from "@tabler/icons-react";
import { cn } from "@workspace/ui/lib/utils";
import { Button } from "../ui/button";
import { HighlightedText } from "../palette-shell/HighlightedText";
import type { CommandItemProps } from "./types";

export interface CommandItemRowProps {
  command: CommandItemProps;
  isSelected: boolean;
  optionId: string;
  onSelect: () => void;
  onTogglePin?: () => void;
}

export function CommandItemRow({ command, isSelected, optionId, onSelect, onTogglePin }: CommandItemRowProps) {
  return (
    <Button
      id={optionId}
      type="button"
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="option"
      aria-selected={isSelected}
      variant="ghost"
      className={cn(
        "group min-w-0 w-full justify-between px-3 py-2 text-left rounded-md transition-colors",
        isSelected && "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] font-medium",
      )}
      onClick={onSelect}
    >
      <span className="flex min-w-0 items-center gap-3">
        {command.icon && <span className="flex h-4 w-4 shrink-0 items-center opacity-70">{command.icon}</span>}
        <span className="truncate text-[var(--sat-text-primary)]">
          <HighlightedText text={command.name} indices={command.indices} indexUnit="utf16" />
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {command.shortcut && <kbd className="text-[10px] font-sans text-[var(--sat-text-muted)]">{command.shortcut}</kbd>}
        {isSelected && <kbd className="text-[10px] font-sans text-[var(--sat-text-muted)]">↵</kbd>}
        {onTogglePin && (
          <span
            // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
            role="button"
            tabIndex={-1}
            title={command.isPinned ? `Unpin ${command.name}` : `Pin ${command.name}`}
            aria-label={command.isPinned ? `Unpin ${command.name}` : `Pin ${command.name}`}
            aria-pressed={command.isPinned}
            className={cn(
              "p-1 rounded-sm transition-all duration-150 shrink-0 flex items-center justify-center",
              command.isPinned
                ? "opacity-100 text-[var(--sat-accent-primary)] hover:bg-[var(--sat-surface-4)]"
                : isSelected
                  ? "opacity-60 hover:opacity-100 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-4)]"
                  : "opacity-0 group-hover:opacity-60 hover:!opacity-100 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-4)]",
            )}
            onMouseDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onTogglePin();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                event.stopPropagation();
                onTogglePin();
              }
            }}
          >
            {command.isPinned ? (
              <IconPinFilled size={14} aria-hidden="true" />
            ) : (
              <IconPin size={14} aria-hidden="true" />
            )}
          </span>
        )}
      </span>
    </Button>
  );
}
