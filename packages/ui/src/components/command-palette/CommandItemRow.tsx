import { IconClock, IconPin } from "@tabler/icons-react";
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
    <div className="flex items-center gap-1">
      <Button
        id={optionId}
        type="button"
        // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="option"
        aria-selected={isSelected}
        variant="ghost"
        className={cn(
          "min-w-0 flex-1 justify-between px-3 py-2 text-left rounded-md transition-colors",
          isSelected && "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] font-medium",
        )}
        onClick={onSelect}
      >
        <span className="flex min-w-0 items-center gap-3">
          {command.category && <span className="text-xs text-[var(--sat-text-muted)]">{command.category}</span>}
          {command.icon && <span className="flex h-4 w-4 shrink-0 items-center opacity-70">{command.icon}</span>}
          <span className="truncate text-[var(--sat-text-primary)]">
            <HighlightedText text={command.name} indices={command.indices} indexUnit="utf16" />
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {command.isRecent && <IconClock size={14} aria-label="Recent" />}
          {command.shortcut && <kbd className="text-[10px] font-sans text-[var(--sat-text-muted)]">{command.shortcut}</kbd>}
          {isSelected && <kbd className="text-[10px] font-sans text-[var(--sat-text-muted)]">↵</kbd>}
        </span>
      </Button>
      {onTogglePin && (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={command.isPinned ? `Unpin ${command.name}` : `Pin ${command.name}`}
          aria-pressed={command.isPinned}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onTogglePin}
        >
          <IconPin size={14} aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}
