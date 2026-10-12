import { DockRecentFiles } from "../../features/tabs";
import { useAppContext } from "../../shared";

/**
 * Left-dock Recent files section (ADR-011 view registry). Shell glue only:
 * the list owns its data (recents LRU); this view supplies the cross-feature
 * "open this note" action.
 */
export function RecentFilesView() {
  const { openNote } = useAppContext();
  return <DockRecentFiles onOpenNote={openNote} />;
}
