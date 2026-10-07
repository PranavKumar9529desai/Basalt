import { DockSearch } from "../../features/search";
import { useWorkspaceActions } from "../../shared";

/**
 * Left-dock Search section (ADR-018 view registry).
 */
export function SearchView() {
  const { openNote } = useWorkspaceActions();

  return <DockSearch onOpenNote={openNote} />;
}

