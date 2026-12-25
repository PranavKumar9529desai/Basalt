import { useCallback } from "react";
import { DockBookmarks } from "../../features/bookmarks";
import type { Workspace, WorkspaceLeaf } from "../../features/workspace";
import type { App } from "../../shared/app";
import { openDockView } from "../../shared/actions/workspaceLeaves";
import { openNote, revealFolder } from "../../shared/actions/workspaceActions";
import { useActiveNote } from "../../shared/hooks/useActiveNote";
import { useLeafVisible } from "../../shared/hooks/useLeafVisible";

export interface BookmarksViewProps {
  /** Explicit hub prop the registry wrapper passes to every view. */
  app?: App;
  leaf?: WorkspaceLeaf | null;
}

/**
 * Left-dock Bookmarks section (ADR-011 view registry).
 */
export function BookmarksView({ app, leaf }: BookmarksViewProps = {}) {
  const visible = useLeafVisible(leaf ?? null);
  const activeNote = useActiveNote(visible);
  const handleOpenSearch = useCallback(
    (query: string) => {
      const ws = app?.workspace as Workspace | undefined;
      if (!ws || !app?.search) return;
      openDockView(ws, "left", "search");
      app.search.getState().setDockSearchQuery(query);
      void app.search.getState().runDockSearch(query);
    },
    [app],
  );

  return (
    <DockBookmarks
      app={app}
      activePath={activeNote?.path}
      onOpenNote={openNote}
      onRevealFolder={revealFolder}
      onOpenSearch={handleOpenSearch}
    />
  );
}
