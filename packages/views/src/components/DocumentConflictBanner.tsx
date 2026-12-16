import { Button } from "@workspace/ui/components/ui/button";

/**
 * Two-action conflict banner for document leaves (canvas/kanban/drawing):
 * the file changed on disk while the leaf holds unsaved edits. Keep mine
 * force-saves over disk; reload discards in-memory edits for the disk copy.
 */
export function DocumentConflictBanner({
  onKeepMine,
  onReload,
}: {
  onKeepMine: () => void;
  onReload: () => void;
}) {
  return (
    <div className="flex items-center gap-3 px-3 py-2 bg-[color-mix(in_srgb,var(--sat-state-danger) 18%,transparent)] border-b border-[var(--sat-state-danger)] sat-type-body text-[var(--sat-text-primary)] shrink-0">
      <span className="flex-1 sat-type-compact leading-snug">
        File changed externally. Keep your edits or reload from disk?
      </span>
      <Button
        type="button"
        size="xs"
        onClick={() => void onKeepMine()}
        className="bg-[var(--sat-state-danger)] text-[var(--sat-text-inverse)] hover:opacity-90 border-transparent"
      >
        Keep mine
      </Button>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={() => void onReload()}
        className="bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] hover:bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
      >
        Reload from disk
      </Button>
    </div>
  );
}
