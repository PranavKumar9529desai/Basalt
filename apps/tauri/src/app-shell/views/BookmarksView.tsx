import { useCallback } from "react";
import { DockBookmarks } from "../../features/bookmarks";
import { useSearchStore } from "../../features/search";
import { useTabsStore } from "../../features/tabs";
import { useAppContext } from "../../shared";

/**
 * Left-dock Bookmarks section (ADR-018 view registry).
 */
export function BookmarksView() {
  const { openNote, revealFolder } = useAppContext();
  const dockOpenView = useTabsStore((s) => s.dockOpenView);
  const setDockSearchQuery = useSearchStore((s) => s.setDockSearchQuery);
  const runDockSearch = useSearchStore((s) => s.runDockSearch);

  const handleOpenSearch = useCallback(
    (query: string) => {
      dockOpenView("left", "search", { expand: true });
      setDockSearchQuery(query);
      void runDockSearch(query);
    },
    [dockOpenView, setDockSearchQuery, runDockSearch],
  );

  return (
    <DockBookmarks
      onOpenNote={openNote}
      onRevealFolder={revealFolder}
      onOpenSearch={handleOpenSearch}
    />
  );
}
