import {
  IconBookmark,
  IconFold,
  IconFoldDown,
  IconFolderPlus,
} from "@tabler/icons-react";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import { useCallback, useEffect, useState } from "react";
import { useBookmarksStore } from "../store";
import type { BookmarkItem } from "../types";
import type { LeafMode } from "@workspace/utils";
import { BookmarkTree } from "./BookmarkTree";

import { useShallow } from "zustand/react/shallow";
interface DockBookmarksProps {
  onOpenNote: (path: string, options?: { line?: number; mode?: LeafMode }) => void;
  onOpenSearch?: (query: string) => void;
  onRevealFolder?: (path: string) => void;
}

export function DockBookmarks({
  onOpenNote,
  onOpenSearch,
  onRevealFolder,
}: DockBookmarksProps) {
  // Atomic subscription: the dock is always mounted, so a whole-store select
  // would re-render it on every bookmarks-store write, including ones that
  // touch fields this component never reads.
  const {
    items,
    loadBookmarks,
    createGroup,
    collapseAllGroups,
    expandAllGroups,
  } = useBookmarksStore(
    useShallow((s) => ({
      items: s.items,
      loadBookmarks: s.loadBookmarks,
      createGroup: s.createGroup,
      collapseAllGroups: s.collapseAllGroups,
      expandAllGroups: s.expandAllGroups,
    })),
  );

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
    (item: BookmarkItem, options?: { mode?: LeafMode }) => {
      if (item.type === "file") {
        onOpenNote(item.path, { mode: options?.mode });
      } else if (item.type === "heading") {
        onOpenNote(item.path, { mode: options?.mode });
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
        <span className="sat-type-label font-medium text-[var(--sat-text-muted)] uppercase tracking-wider">
          Bookmarks
        </span>
        <div className="flex items-center gap-0.5">
          <ToolbarIconButton
            size="icon"
            label="New bookmark group"
            onClick={() => void createGroup("New Group")}
            className="h-6 w-6 hover:bg-[var(--sat-surface-2)]"
            icon={<IconFolderPlus size={14} />}
          />
          <ToolbarIconButton
            size="icon"
            label={allCollapsed ? "Expand all groups" : "Collapse all groups"}
            onClick={handleToggleCollapseAll}
            className="h-6 w-6 hover:bg-[var(--sat-surface-2)]"
            icon={allCollapsed ? <IconFoldDown size={14} /> : <IconFold size={14} />}
          />
        </div>
      </div>

      {/* Bookmarks Tree or Empty State */}
      <div className="flex-1 min-h-0 overflow-y-auto px-1 py-1.5">
        {items.length === 0 ? (
          <div className="flex h-full min-h-0 flex-col items-center justify-center p-4 text-center sat-type-compact text-[var(--sat-text-muted)]">
            <IconBookmark
              size={28}
              className="mb-2 opacity-40 text-[var(--sat-text-muted)]"
            />
            <p className="font-medium text-[var(--sat-text-primary)] mb-1">
              No Bookmarks
            </p>
            <p className="max-w-44 sat-type-label leading-relaxed">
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
