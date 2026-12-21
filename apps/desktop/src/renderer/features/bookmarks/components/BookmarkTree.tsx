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
import * as bookmarkService from "../lib/bookmarkService";
import { useBookmarksStore } from "../store";
import type { LeafMode } from "@workspace/utils";
import type { BookmarkGroupItem, BookmarkItem } from "../types";
import { BookmarkItemRow, bookmarkTitleKey } from "./BookmarkItemRow";

interface BookmarkTreeProps {
  items: BookmarkItem[];
  depth?: number;
  onOpen: (item: BookmarkItem, options?: { mode?: LeafMode }) => void;
  collisionKeys: ReadonlySet<string>;
  activePath?: string | null;
}

/** Leaf bookmarks below a node, counting nested groups recursively. */
export function countBookmarkLeaves(items: readonly BookmarkItem[]): number {
  return items.reduce(
    (total, item) =>
      total + (item.type === "group" ? countBookmarkLeaves(item.items) : 1),
    0,
  );
}

/** Titles shared by more than one file/heading bookmark in the whole tree. */
export function collectCollisionTitles(
  items: readonly BookmarkItem[],
): ReadonlySet<string> {
  const counts = new Map<string, number>();
  const visit = (nodes: readonly BookmarkItem[]) => {
    for (const node of nodes) {
      if (node.type === "group") {
        visit(node.items);
        continue;
      }
      const key = bookmarkTitleKey(node);
      if (key !== null) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  };
  visit(items);
  return new Set(
    [...counts].filter(([, count]) => count > 1).map(([key]) => key),
  );
}

export function BookmarkTree({
  items,
  depth = 0,
  onOpen,
  collisionKeys,
  activePath,
}: BookmarkTreeProps) {
  return (
    <div className="flex flex-col gap-px">
      {items.map((item) => {
        if (item.type === "group") {
          return (
            <BookmarkGroupRow
              key={item.id}
              group={item}
              depth={depth}
              onOpen={onOpen}
              collisionKeys={collisionKeys}
              activePath={activePath}
            />
          );
        }
        return (
          <BookmarkItemRow
            key={item.id}
            item={item}
            onOpen={onOpen}
            collisionKeys={collisionKeys}
            activePath={activePath}
          />
        );
      })}
    </div>
  );
}

interface BookmarkGroupRowProps {
  group: BookmarkGroupItem;
  depth: number;
  onOpen: (item: BookmarkItem, options?: { mode?: LeafMode }) => void;
  collisionKeys: ReadonlySet<string>;
  activePath?: string | null;
}

function BookmarkGroupRow({
  group,
  depth,
  onOpen,
  collisionKeys,
  activePath,
}: BookmarkGroupRowProps) {
  const collapsedGroups = useBookmarksStore((s) => s.collapsedGroups);
  const toggleGroupCollapse = useBookmarksStore((s) => s.toggleGroupCollapse);
  const removeBookmark = bookmarkService.removeBookmark;
  const renameBookmark = bookmarkService.renameBookmark;
  const createGroup = bookmarkService.createGroup;

  const isCollapsed = Boolean(collapsedGroups[group.id]);
  const descendantCount = countBookmarkLeaves(group.items);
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

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Escape") {
        cancelledRef.current = true;
        setIsRenaming(false);
      }
    },
    [],
  );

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
              <Icon
                name="folder"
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
                className="h-6 sat-type-compact px-1 py-0 bg-transparent border-0 focus-visible:ring-0"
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
            <div className="flex h-[26px] items-center gap-0.5 rounded-[var(--sat-radius-sm)] px-1 hover:bg-[var(--sat-surface-2)] sat-type-compact select-none">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => toggleGroupCollapse(group.id)}
                className="h-5 w-5 shrink-0 p-0 text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
                aria-label={`Toggle group "${group.title}"`}
                aria-expanded={!isCollapsed}
              >
                {isCollapsed ? (
                  <Icon name="chevron-right" size={12} />
                ) : (
                  <Icon name="chevron-down" size={12} />
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => toggleGroupCollapse(group.id)}
                aria-label={`${group.title} ${descendantCount}`}
                className="flex h-full flex-1 items-center gap-1.5 min-w-0 text-left px-0.5 justify-start font-medium text-[var(--sat-text-primary)] hover:bg-transparent"
              >
                <Icon
                  name="folder"
                  size={14}
                  className="shrink-0 text-[var(--sat-text-muted)]"
                />
                <span className="min-w-0 flex-1 truncate">{group.title}</span>
                <span className="ml-auto shrink-0 pr-1 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
                  {descendantCount}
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
            data-agent-confirm={`Deletes the "${group.title}" group and the ${descendantCount} bookmark(s) inside it`}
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
              collisionKeys={collisionKeys}
              activePath={activePath}
            />
          )}
        </div>
      )}
    </div>
  );
}
