import { IconClock, IconPin } from "@tabler/icons-react";
import { Button } from "../ui/button";
import { HighlightedText } from "../palette-shell/HighlightedText";
import type { CommandItemProps } from "./types";

export interface CommandItemRowProps {
  command: CommandItemProps;
  isSelected: boolean;
  optionId: string;
  onSelect: () => void;
}

export function CommandItemRow({ command, isSelected, optionId, onSelect }: CommandItemRowProps) {
  return (
    <Button
      id={optionId}
      type="button"
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="option"
      aria-selected={isSelected}
      variant="ghost"
      className="w-full justify-between px-3 py-2 text-left"
      onClick={onSelect}
    >
      <span className="flex min-w-0 items-center gap-3">
        {command.category && <span className="text-xs text-[var(--sat-text-muted)]">{command.category}</span>}
        {command.icon && <span className="flex h-4 w-4 shrink-0 items-center opacity-70">{command.icon}</span>}
        <span className="truncate text-[var(--sat-text-primary)]">
          <HighlightedText text={command.name} indices={command.indices} />
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {command.isPinned && <IconPin size={14} aria-label="Pinned" />}
        {command.isRecent && <IconClock size={14} aria-label="Recent" />}
        {command.shortcut && <kbd className="text-[10px] font-sans text-[var(--sat-text-muted)]">{command.shortcut}</kbd>}
        {isSelected && <kbd className="text-[10px] font-sans text-[var(--sat-text-muted)]">↵</kbd>}
      </span>
    </Button>
  );
}
