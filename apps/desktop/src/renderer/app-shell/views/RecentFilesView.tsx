import { DockRecentFiles } from "./DockRecentFiles";
import { openNote } from "../../shared/actions/workspaceActions";
import { useActiveNote } from "../../shared/hooks/useActiveNote";

/**
 * Left-dock Recent files section (ADR-011 view registry). Shell glue only:
 * the list owns its data (recents LRU); this view supplies the cross-feature
 * "open this note" action and active-note highlight.
 */
export function RecentFilesView() {
  const activeNote = useActiveNote();
  return <DockRecentFiles onOpenNote={openNote} activePath={activeNote?.path} />;
}
