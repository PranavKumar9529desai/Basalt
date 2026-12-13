import { useCallback } from "react";
import { DockBookmarks } from "../../features/bookmarks";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import the defining search store only; the barrel re-exports DockSearch/SearchModal into the boot graph
import { useSearchStore } from "../../features/search/store";
import { getAppRuntime } from "../../shared/actions/appRuntimeRef";
import { openDockView } from "../../shared/actions/workspaceLeaves";
import { openNote, revealFolder } from "../../shared/actions/workspaceActions";

/**
 * Left-dock Bookmarks section (ADR-011 view registry).
 */
export function BookmarksView() {
  const setDockSearchQuery = useSearchStore((s) => s.setDockSearchQuery);
  const runDockSearch = useSearchStore((s) => s.runDockSearch);

  const handleOpenSearch = useCallback(
    (query: string) => {
      const ws = getAppRuntime()?.workspace;
      if (ws) openDockView(ws, "left", "search");
      else return;
      setDockSearchQuery(query);
      void runDockSearch(query);
    },
    [setDockSearchQuery, runDockSearch],
  );

  return (
    <DockBookmarks
      onOpenNote={openNote}
      onRevealFolder={revealFolder}
      onOpenSearch={handleOpenSearch}
    />
  );
}
