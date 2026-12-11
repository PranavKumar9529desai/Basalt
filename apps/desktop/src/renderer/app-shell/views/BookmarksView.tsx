import { useCallback } from "react";
import { DockBookmarks } from "../../features/bookmarks";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import the defining search store only; the barrel re-exports DockSearch/SearchModal into the boot graph
import { useSearchStore } from "../../features/search/store";
import { useTabsStore } from "../../features/tabs";
import { openNote, revealFolder } from "../../shared/actions/workspaceActions";

/**
 * Left-dock Bookmarks section (ADR-011 view registry).
 */
export function BookmarksView() {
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
