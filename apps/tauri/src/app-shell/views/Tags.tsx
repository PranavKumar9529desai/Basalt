import { useSearchStore } from "../../features/search/store";
import { TagsSidebar } from "../../features/vault/components/TagsSidebar";
import { PropertiesPanel } from "./PropertiesPanel";

/**
 * Right-dock Tags section (ADR-018 view registry). Shell glue only: the
 * sidebar owns its own data (vault IPC); this view supplies the
 * cross-feature "open search with `tag:<tag>`" action.
 */
export function Tags() {
  const openSearchWithQuery = useSearchStore((s) => s.openSearchWithQuery);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1">
        <TagsSidebar onOpenTag={(tag) => void openSearchWithQuery(`tag:${tag}`)} />
      </div>
      <PropertiesPanel />
    </div>
  );
}
