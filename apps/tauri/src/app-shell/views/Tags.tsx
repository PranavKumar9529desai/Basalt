import { useSearchStore } from "../../features/search";
import { TagsView as TagsList } from "../../features/vault";
import { NoteProperties } from "./NoteProperties";

/**
 * Right-dock Tags section (ADR-018 view registry). Shell glue only: the
 * view owns its own data (vault IPC); this view supplies the
 * cross-feature "open search with `tag:<tag>`" action.
 */
export function TagsView() {
  const openSearchWithQuery = useSearchStore((s) => s.openSearchWithQuery);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1">
        <TagsList onOpenTag={(tag) => void openSearchWithQuery(`tag:${tag}`)} />
      </div>
      <NoteProperties />
    </div>
  );
}
