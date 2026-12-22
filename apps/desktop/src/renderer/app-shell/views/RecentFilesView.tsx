import { useCallback, useSyncExternalStore } from "react";
import { DockRecentFiles } from "./DockRecentFiles";
import { openNote } from "../../shared/actions/workspaceActions";
import { useActiveNote } from "../../shared/hooks/useActiveNote";
import { useLeafVisible } from "../../shared/hooks/useLeafVisible";
import type { WorkspaceLeaf } from "../../features/workspace";
import type { App } from "../../shared/app";

const EMPTY_PATHS: readonly string[] = [];

/**
 * Left-dock Recent files section (ADR-011 view registry). Shell glue only:
 * the list pulls recents from the hub model while its leaf is visible.
 */
export function RecentFilesView({
  leaf,
  app,
}: {
  leaf?: WorkspaceLeaf | null;
  app?: App;
} = {}) {
  const visible = useLeafVisible(leaf ?? null);
  const recents = app?.recents;
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!visible || !recents) return () => {};
      return recents.subscribe(onStoreChange);
    },
    [visible, recents],
  );
  const paths = useSyncExternalStore(
    subscribe,
    () => recents?.getPaths() ?? EMPTY_PATHS,
    () => EMPTY_PATHS,
  );
  const activeNote = useActiveNote(visible);
  if (!visible || !recents) return null;
  return (
    <DockRecentFiles
      paths={paths}
      onOpenNote={openNote}
      onClear={() => recents.clearRecents()}
      onRemove={(path) => recents.removeRecent(path)}
      activePath={activeNote?.path}
    />
  );
}
