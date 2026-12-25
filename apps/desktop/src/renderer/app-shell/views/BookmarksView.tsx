import { useEffect, useState, useSyncExternalStore } from "react";
import { DockBookmarks } from "../../features/bookmarks";
import {
  openNote,
  revealFolder,
} from "../../shared/actions/workspaceActions";
import {
  BookmarksDockController,
  type BookmarksViewProps,
} from "./BookmarksView.native";

export type { BookmarksViewProps };

/**
 * Left-dock Bookmarks section (ADR-011 view registry).
 *
 * Thin React compatibility wrapper until shared registration wiring (#647)
 * mounts the native `BasaltView` directly. Visibility/active-note tracking
 * and view behaviour live in the native controller.
 */
export function BookmarksView({ app, leaf }: BookmarksViewProps = {}) {
  const [controller] = useState(() => new BookmarksDockController());
  const snapshot = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
    controller.getSnapshot,
  );
  useEffect(() => {
    controller.start();
    return () => controller.dispose();
  }, [controller]);
  useEffect(() => {
    controller.update(app, leaf);
  });

  return (
    <DockBookmarks
      app={app}
      activePath={snapshot.activePath}
      onOpenNote={openNote}
      onRevealFolder={revealFolder}
      onOpenSearch={controller.openSearch}
    />
  );
}
