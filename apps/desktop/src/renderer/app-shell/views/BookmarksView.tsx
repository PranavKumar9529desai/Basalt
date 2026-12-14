import { useCallback } from "react";
import { DockBookmarks } from "../../features/bookmarks";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.2d): import the defining search store only; the barrel re-exports DockSearch/SearchModal into the boot graph
import { useSearchStore } from "../../features/search/store";
import type { Workspace } from "../../features/workspace";
import type { App } from "../../shared/app";
import { openDockView } from "../../shared/actions/workspaceLeaves";
import { openNote, revealFolder } from "../../shared/actions/workspaceActions";

export interface BookmarksViewProps {
  /** Explicit hub prop the registry wrapper passes to every view. */
  app?: App;
}

/**
 * Left-dock Bookmarks section (ADR-011 view registry).
 */
export function BookmarksView({ app }: BookmarksViewProps = {}) {
  const setDockSearchQuery = useSearchStore((s) => s.setDockSearchQuery);
  const runDockSearch = useSearchStore((s) => s.runDockSearch);

  const handleOpenSearch = useCallback(
    (query: string) => {
      const ws = app?.workspace as Workspace | undefined;
      if (!ws) return;
      openDockView(ws, "left", "search");
      setDockSearchQuery(query);
      void runDockSearch(query);
    },
    [app, setDockSearchQuery, runDockSearch],
  );

  return (
    <DockBookmarks
      app={app}
      onOpenNote={openNote}
      onRevealFolder={revealFolder}
      onOpenSearch={handleOpenSearch}
    />
  );
}
