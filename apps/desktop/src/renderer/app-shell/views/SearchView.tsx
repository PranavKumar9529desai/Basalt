import { useCallback } from "react";
import { addBookmark } from "../../features/bookmarks";
import { DockSearch } from "../../features/search";
import { openNote } from "../../shared/actions/workspaceActions";

/**
 * Left-dock Search section (ADR-011 view registry).
 */
export function SearchView() {
  const handleBookmarkSearch = useCallback((query: string) => {
    void addBookmark({ type: "search", query });
  }, []);

  return (
    <DockSearch
      onOpenNote={openNote}
      onBookmarkSearch={handleBookmarkSearch}
    />
  );
}

