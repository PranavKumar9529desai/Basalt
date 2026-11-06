import { useCallback } from "react";
import { useBookmarksStore } from "../../features/bookmarks";
import { DockSearch } from "../../features/search";
import { openNote } from "../../shared/actions/workspaceActions";

/**
 * Left-dock Search section (ADR-011 view registry).
 */
export function SearchView() {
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

