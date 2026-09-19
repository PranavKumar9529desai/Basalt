import { IconSearch } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { useSearchStore } from "../../features/search";

/**
 * Left-dock Search section (ADR-018 view registry).
 */
export function SearchView() {
  const openSearch = useSearchStore((s) => s.openSearch);

  return (
    <div className="flex h-full min-h-0 flex-col p-3 text-[var(--sat-text-muted)]">
      <Button
        type="button"
        variant="ghost"
        onClick={openSearch}
        className="flex w-full justify-start items-center gap-2 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-3 py-2 text-xs text-[var(--sat-text-muted)] hover:border-[var(--sat-accent-primary)]/50 hover:text-[var(--sat-text-primary)]"
      >
        <IconSearch size={14} className="shrink-0" />
        <span>Search in vault…</span>
      </Button>
      <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-[var(--sat-text-muted)]">
        Search notes, headings, and tags
      </div>
    </div>
  );
}
