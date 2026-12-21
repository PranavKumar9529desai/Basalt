import { Icon } from "@workspace/ui/components/icons";
import { basename, dirname, stemOf } from "@workspace/ui";
import { Button } from "@workspace/ui/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@workspace/ui/components/ui/context-menu";
import { Input } from "@workspace/ui/components/ui/input";
import { cn } from "@workspace/ui/lib/utils";
import { useCallback, useRef, useState } from "react";
import type { LeafMode } from "@workspace/utils";
import * as bookmarkService from "../lib/bookmarkService";
import type { BookmarkItem } from "../types";
import { BookmarkIcon } from "./BookmarkIcon";

interface BookmarkItemRowProps {
  item: BookmarkItem;
  onOpen: (item: BookmarkItem, options?: { mode?: LeafMode }) => void;
  collisionKeys?: ReadonlySet<string>;
  activePath?: string | null;
}

/** Primary row label: a custom title wins, otherwise the item's own name. */
export function bookmarkDisplayTitle(item: BookmarkItem): string {
  if (item.title) return item.title;
  switch (item.type) {
    case "file":
      return stemOf(item.path) || item.path;
    case "folder":
      return basename(item.path);
    case "search":
      return item.query;
    case "heading":
      return stemOf(item.path) || basename(item.path);
    case "group":
      return item.title;
  }
}

/** Title used by the collision pass: only rows that can carry folder context. */
export function bookmarkTitleKey(item: BookmarkItem): string | null {
  return item.type === "file" || item.type === "heading"
    ? bookmarkDisplayTitle(item)
    : null;
}

function bookmarkFolderContext(item: BookmarkItem): string {
  return item.type === "file" || item.type === "heading"
    ? dirname(item.path)
    : "";
}

function bookmarkTypeContext(item: BookmarkItem): string {
  if (item.type === "heading") {
    return item.title
      ? `${stemOf(item.path)} § ${item.subpath}`
      : `§ ${item.subpath}`;
  }
  if (item.type === "search" && item.title) return `“${item.query}”`;
  return "";
}

export function BookmarkItemRow({
  item,
  onOpen,
  collisionKeys,
  activePath,
}: BookmarkItemRowProps) {
  const removeBookmark = bookmarkService.removeBookmark;
  const renameBookmark = bookmarkService.renameBookmark;

  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelledRef = useRef(false);

  const displayTitle = bookmarkDisplayTitle(item);
  const titleKey = bookmarkTitleKey(item);
  const collides = titleKey !== null && (collisionKeys?.has(titleKey) ?? false);
  const folderContext = collides ? bookmarkFolderContext(item) : "";
  const typeContext = bookmarkTypeContext(item);
  const isActive =
    (item.type === "file" || item.type === "heading") &&
    Boolean(activePath && item.path === activePath);

  const handleStartRename = useCallback(() => {
    cancelledRef.current = false;
    setRenameValue(displayTitle);
    setIsRenaming(true);
  }, [displayTitle]);

  const handleCommitRename = useCallback(
    async (nextValue: string) => {
      if (cancelledRef.current) return;
      cancelledRef.current = true;
      const trimmed = nextValue.trim();
      if (trimmed && trimmed !== displayTitle) {
        await renameBookmark(item.id, trimmed);
      }
      setIsRenaming(false);
    },
    [displayTitle, renameBookmark, item.id],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Escape") {
        cancelledRef.current = true;
        setIsRenaming(false);
      }
    },
    [],
  );

  if (isRenaming) {
    return (
      <form
        className="flex items-center gap-1.5 px-2 py-0.5"
        onSubmit={(e) => {
          e.preventDefault();
          void handleCommitRename(inputRef.current?.value ?? renameValue);
        }}
      >
        <BookmarkIcon item={item} />
        <Input
          value={renameValue}
          aria-label={`Rename bookmark "${displayTitle}"`}
          onChange={(e) => setRenameValue(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={(e) => void handleCommitRename(e.currentTarget.value)}
          ref={(el) => {
            inputRef.current = el;
            el?.focus();
          }}
          className="h-6 sat-type-compact px-1 py-0 bg-transparent border-0 focus-visible:ring-0"
        />
        <Button
          type="submit"
          tabIndex={-1}
          className="sr-only"
          aria-label={`Confirm rename of bookmark "${displayTitle}"`}
        >
          Confirm
        </Button>
      </form>
    );
  }

  return (
    <ContextMenu>
      <ContextMenuTrigger className="w-full">
        <Button
          type="button"
          variant="ghost"
          onClick={() => onOpen(item)}
          className={cn(
            "flex h-[26px] w-full items-center gap-1.5 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-left justify-start font-normal text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)] select-none group",
            isActive && "bg-[var(--sat-surface-2)] font-medium",
          )}
        >
          <BookmarkIcon item={item} />
          <span className="flex min-w-0 flex-1 items-baseline gap-1">
            <span className="min-w-0 truncate">{displayTitle}</span>
            {folderContext && (
              <span className="min-w-0 truncate sat-type-micro text-[var(--sat-text-muted)]">
                {" · "}
                {folderContext}
              </span>
            )}
            {typeContext && (
              <span className="shrink-0 sat-type-micro text-[var(--sat-text-muted)]">
                {" · "}
                {typeContext}
              </span>
            )}
          </span>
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
