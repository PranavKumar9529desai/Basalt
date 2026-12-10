import { Icon } from "@workspace/ui/components/icons";
import { basename } from "@workspace/ui";
import { Button } from "@workspace/ui/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@workspace/ui/components/ui/context-menu";
import { Input } from "@workspace/ui/components/ui/input";
import { useCallback, useState } from "react";
import type { LeafMode } from "@workspace/utils";
import { useBookmarksStore } from "../store";
import type { BookmarkItem } from "../types";
import { BookmarkIcon } from "./BookmarkIcon";

interface BookmarkItemRowProps {
  item: BookmarkItem;
  onOpen: (item: BookmarkItem, options?: { mode?: LeafMode }) => void;
}

export function BookmarkItemRow({ item, onOpen }: BookmarkItemRowProps) {
  const removeBookmark = useBookmarksStore((s) => s.removeBookmark);
  const renameBookmark = useBookmarksStore((s) => s.renameBookmark);

  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");

  const displayTitle = item.title
    ? item.title
    : item.type === "file"
      ? basename(item.path)
      : item.type === "folder"
        ? basename(item.path)
        : item.type === "search"
          ? item.query
          : item.type === "heading"
            ? `${basename(item.path)} > ${item.subpath}`
            : item.title;

  const handleStartRename = useCallback(() => {
    setRenameValue(displayTitle);
    setIsRenaming(true);
  }, [displayTitle]);

  const handleCommitRename = useCallback(async () => {
    const trimmed = renameValue.trim();
    if (trimmed && trimmed !== displayTitle) {
      await renameBookmark(item.id, trimmed);
    }
    setIsRenaming(false);
  }, [renameValue, displayTitle, renameBookmark, item.id]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        void handleCommitRename();
      } else if (e.key === "Escape") {
        setIsRenaming(false);
      }
    },
    [handleCommitRename],
  );

  if (isRenaming) {
    return (
      <div className="flex items-center gap-1.5 px-2 py-0.5">
        <BookmarkIcon item={item} />
        <Input
          value={renameValue}
          aria-label={`Rename bookmark "${displayTitle}"`}
          onChange={(e) => setRenameValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={() => void handleCommitRename()}
          ref={(el) => el?.focus()}
          className="h-6 sat-type-compact px-1 py-0 bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)]"
        />
      </div>
    );
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger className="w-full">
        <Button
          type="button"
          variant="ghost"
          onClick={() => onOpen(item)}
          className="flex w-full items-center gap-1.5 px-2 py-1 h-auto rounded sat-type-compact text-left justify-start font-normal text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-1)] select-none group"
        >
          <BookmarkIcon item={item} />
          <span className="flex-1 truncate">{displayTitle}</span>
          {item.type === "search" && (
            <span className="shrink-0 sat-type-micro px-1 rounded bg-[var(--sat-surface-2)] text-[var(--sat-text-muted)]">
              search
            </span>
          )}
        </Button>
      </ContextMenuTrigger>
      <ContextMenuContent className="sat-type-compact bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)]">
        <ContextMenuItem
          onClick={() => onOpen(item)}
          className="flex items-center gap-2 sat-type-compact"
        >
          <Icon name="external-link" size={13} />
          <span>Open</span>
        </ContextMenuItem>
        <ContextMenuItem
          onClick={() => onOpen(item, { mode: "split" })}
          className="flex items-center gap-2 sat-type-compact"
        >
          <Icon name="arrow-right" size={13} />
          <span>Open to the side</span>
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          onClick={handleStartRename}
          className="flex items-center gap-2 sat-type-compact"
        >
          <Icon name="edit" size={13} />
          <span>Rename</span>
        </ContextMenuItem>
        <ContextMenuItem
          variant="destructive"
          data-agent-confirm={`Removes the "${displayTitle}" bookmark`}
          onClick={() => void removeBookmark(item.id)}
          className="flex items-center gap-2 sat-type-compact"
        >
          <Icon name="trash" size={13} />
          <span>Remove bookmark</span>
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
