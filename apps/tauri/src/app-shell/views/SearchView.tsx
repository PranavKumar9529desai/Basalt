import { useCallback } from "react";
import { useBookmarksStore } from "../../features/bookmarks";
import { DockSearch } from "../../features/search";
import { useWorkspaceActions } from "../../shared";

/**
 * Left-dock Search section (ADR-011 view registry).
 */
export function SearchView() {
  const { openNote } = useWorkspaceActions();
  const addBookmark = useBookmarksStore((s) => s.addBookmark);

  const handleBookmarkSearch = useCallback(
    (query: string) => {
      void addBookmark({ type: "search", query });
    },
    [addBookmark],
  );

  return (
    <DockSearch
      onOpenNote={openNote}
      onBookmarkSearch={handleBookmarkSearch}
    />
  );
}

