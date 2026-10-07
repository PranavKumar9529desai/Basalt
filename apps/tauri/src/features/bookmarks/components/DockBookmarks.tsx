import {
  IconBookmark,
  IconFold,
  IconFoldDown,
  IconFolderPlus,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { useCallback, useEffect, useState } from "react";
import { useBookmarksStore } from "../store";
import type { BookmarkItem } from "../types";
import { BookmarkTree } from "./BookmarkTree";

interface DockBookmarksProps {
  onOpenNote: (path: string, options?: { line?: number; split?: boolean }) => void;
  onOpenSearch?: (query: string) => void;
  onRevealFolder?: (path: string) => void;
}

export function DockBookmarks({
  onOpenNote,
  onOpenSearch,
  onRevealFolder,
}: DockBookmarksProps) {
  const {
    items,
    loadBookmarks,
    createGroup,
    collapseAllGroups,
    expandAllGroups,
  } = useBookmarksStore();

  const [allCollapsed, setAllCollapsed] = useState(false);

  useEffect(() => {
    void loadBookmarks();
  }, [loadBookmarks]);

  const handleToggleCollapseAll = useCallback(() => {
    if (allCollapsed) {
      expandAllGroups();
      setAllCollapsed(false);
    } else {
      collapseAllGroups();
      setAllCollapsed(true);
    }
  }, [allCollapsed, expandAllGroups, collapseAllGroups]);

  const handleOpenItem = useCallback(
    (item: BookmarkItem, options?: { split?: boolean }) => {
      if (item.type === "file") {
        onOpenNote(item.path, { split: options?.split });
      } else if (item.type === "heading") {
        onOpenNote(item.path, { split: options?.split });
      } else if (item.type === "search") {
        if (onOpenSearch) {
          onOpenSearch(item.query);
        }
      } else if (item.type === "folder") {
        if (onRevealFolder) {
          onRevealFolder(item.path);
        }
      }
    },
    [onOpenNote, onOpenSearch, onRevealFolder],
  );

  return (
    <div className="flex h-full min-h-0 flex-col text-[var(--sat-text-primary)]">
      {/* Top Header Actions */}
      <div className="flex items-center justify-between px-2 py-1 border-b border-[var(--sat-layout-border)] text-[var(--sat-text-muted)]">
        <span className="text-[11px] font-medium text-[var(--sat-text-muted)] uppercase tracking-wider">
          Bookmarks
        </span>
        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => void createGroup("New Group")}
            className="h-6 w-6 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]"
            title="New bookmark group"
            aria-label="New bookmark group"
          >
            <IconFolderPlus size={14} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={handleToggleCollapseAll}
            className="h-6 w-6 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]"
            title={allCollapsed ? "Expand all groups" : "Collapse all groups"}
            aria-label={allCollapsed ? "Expand all groups" : "Collapse all groups"}
          >
            {allCollapsed ? <IconFoldDown size={14} /> : <IconFold size={14} />}
          </Button>
        </div>
      </div>

      {/* Bookmarks Tree or Empty State */}
      <div className="flex-1 min-h-0 overflow-y-auto px-1 py-1.5">
        {items.length === 0 ? (
          <div className="flex h-full min-h-0 flex-col items-center justify-center p-4 text-center text-xs text-[var(--sat-text-muted)]">
            <IconBookmark
              size={28}
              className="mb-2 opacity-40 text-[var(--sat-text-muted)]"
            />
            <p className="font-medium text-[var(--sat-text-primary)] mb-1">
              No Bookmarks
            </p>
            <p className="max-w-44 text-[11px] leading-relaxed">
              Bookmark notes, searches, and headings for quick access.
            </p>
          </div>
        ) : (
          <BookmarkTree items={items} onOpen={handleOpenItem} />
        )}
      </div>
    </div>
  );
}
