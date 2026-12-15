import { useCallback } from "react";
import { addBookmark } from "../../features/bookmarks";
import { DockSearch } from "../../features/search";
import type { SearchAppLike } from "../../features/search";
import { openNote } from "../../shared/actions/workspaceActions";

/**
 * Left-dock Search section (ADR-011 view registry). Freshness wiring only:
 * the hub `app` slice the registry passes in feeds DockSearch's typed-batch
 * subscription, so external edits re-run the active query.
 */
export function SearchView({ app }: { app?: SearchAppLike | null } = {}) {
  const handleBookmarkSearch = useCallback((query: string) => {
    void addBookmark({ type: "search", query });
  }, []);

  return (
    <DockSearch
      app={app}
      onOpenNote={openNote}
      onBookmarkSearch={handleBookmarkSearch}
    />
  );
}
