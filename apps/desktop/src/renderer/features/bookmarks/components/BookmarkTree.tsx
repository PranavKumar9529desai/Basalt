import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@workspace/ui/components/ui/context-menu";
import { Input } from "@workspace/ui/components/ui/input";
import { useCallback, useRef, useState } from "react";
import { useBookmarksStore } from "../store";
import type { LeafMode } from "@workspace/utils";
import type { BookmarkGroupItem, BookmarkItem } from "../types";
import { BookmarkItemRow } from "./BookmarkItemRow";

interface BookmarkTreeProps {
  items: BookmarkItem[];
  depth?: number;
  onOpen: (item: BookmarkItem, options?: { mode?: LeafMode }) => void;
}

export function BookmarkTree({ items, depth = 0, onOpen }: BookmarkTreeProps) {
  return (
    <div className="flex flex-col space-y-0.5">
      {items.map((item) => {
        if (item.type === "group") {
          return (
            <BookmarkGroupRow
              key={item.id}
              group={item}
              depth={depth}
              onOpen={onOpen}
            />
          );
        }
        return <BookmarkItemRow key={item.id} item={item} onOpen={onOpen} />;
      })}
    </div>
  );
}

interface BookmarkGroupRowProps {
  group: BookmarkGroupItem;
  depth: number;
  onOpen: (item: BookmarkItem, options?: { mode?: LeafMode }) => void;
}

function BookmarkGroupRow({ group, depth, onOpen }: BookmarkGroupRowProps) {
  const collapsedGroups = useBookmarksStore((s) => s.collapsedGroups);
  const toggleGroupCollapse = useBookmarksStore((s) => s.toggleGroupCollapse);
  const removeBookmark = useBookmarksStore((s) => s.removeBookmark);
  const renameBookmark = useBookmarksStore((s) => s.renameBookmark);
  const createGroup = useBookmarksStore((s) => s.createGroup);

  const isCollapsed = Boolean(collapsedGroups[group.id]);
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(group.title);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelledRef = useRef(false);

  const handleStartRename = useCallback(() => {
    cancelledRef.current = false;
    setRenameValue(group.title);
    setIsRenaming(true);
  }, [group.title]);

  const handleCommitRename = useCallback(
    async (nextValue: string) => {
      if (cancelledRef.current) return;
      cancelledRef.current = true;
      const trimmed = nextValue.trim();
      if (trimmed && trimmed !== group.title) {
        await renameBookmark(group.id, trimmed);
      }
      setIsRenaming(false);
    },
    [group.title, renameBookmark, group.id],
  );

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      cancelledRef.current = true;
      setIsRenaming(false);
    }
  }, []);

  return (
    <div className="flex flex-col">
      <ContextMenu>
        <ContextMenuTrigger className="w-full">
          {isRenaming ? (
            <form
              className="flex items-center gap-1.5 px-2 py-0.5"
              onSubmit={(e) => {
                e.preventDefault();
                void handleCommitRename(inputRef.current?.value ?? renameValue);
              }}
            >
              <Icon name="folder"
                size={14}
                className="shrink-0 text-[var(--sat-text-muted)]"
              />
              <Input
                value={renameValue}
                aria-label={`Rename group "${group.title}"`}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={handleKeyDown}
                onBlur={(e) => void handleCommitRename(e.currentTarget.value)}
                ref={(el) => {
                  inputRef.current = el;
                  el?.focus();
                }}
                className="h-6 sat-type-compact px-1 py-0 bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)]"
              />
              <Button
                type="submit"
                tabIndex={-1}
                className="sr-only"
                aria-label={`Confirm rename of group "${group.title}"`}
              >
                Confirm
              </Button>
            </form>
          ) : (
            <div className="flex items-center gap-1 px-1 py-0.5 rounded hover:bg-[var(--sat-surface-1)] sat-type-compact select-none">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => toggleGroupCollapse(group.id)}
                className="h-5 w-5 p-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
                aria-label={`Toggle group "${group.title}"`}
                aria-expanded={!isCollapsed}
              >
                {isCollapsed ? (
                  <Icon name="chevron-right" size={13} />
                ) : (
                  <Icon name="chevron-down" size={13} />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => toggleGroupCollapse(group.id)}
                className="flex flex-1 items-center gap-1.5 min-w-0 text-left h-auto py-0.5 px-1 justify-start font-medium text-[var(--sat-text-primary)] hover:bg-transparent"
              >
                <Icon name="folder"
                  size={14}
                  className="shrink-0 text-[var(--sat-text-muted)]"
                />
                <span className="flex-1 truncate">{group.title}</span>
                <span className="shrink-0 rounded bg-[var(--sat-surface-2)] px-1.5 py-0.2 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
                  {group.items.length}
                </span>
              </Button>
            </div>
          )}
        </ContextMenuTrigger>
        <ContextMenuContent className="sat-type-compact bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)]">
          <ContextMenuItem
            onClick={() => void createGroup("New Group", group.id)}
            className="flex items-center gap-2 sat-type-compact"
          >
            <Icon name="folder-plus" size={13} />
            <span>New sub-group</span>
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
            data-agent-confirm={`Deletes the "${group.title}" group and the ${group.items.length} bookmark(s) inside it`}
            onClick={() => void removeBookmark(group.id)}
            className="flex items-center gap-2 sat-type-compact"
          >
            <Icon name="trash" size={13} />
            <span>Delete group</span>
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      {!isCollapsed && (
        <div className="ml-3 pl-1.5 border-l border-[var(--sat-layout-border)]">
          {group.items.length === 0 ? (
            <div className="px-2 py-1 sat-type-label text-[var(--sat-text-muted)] italic">
              Empty group
            </div>
          ) : (
            <BookmarkTree
              items={group.items}
              depth={depth + 1}
              onOpen={onOpen}
            />
          )}
        </div>
      )}
    </div>
  );
}
