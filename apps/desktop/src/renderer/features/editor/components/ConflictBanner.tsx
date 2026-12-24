import { Button } from "@workspace/ui/components/ui/button";

export interface ConflictBannerProps {
  onKeepMine: () => void;
  onDiscard: () => void;
  onSaveConflictCopy: () => void;
}

/**
 * Shown when the open file changed on disk while the tab had unsaved edits.
 * Presentational only — the decision logic (what counts as a conflict, what
 * "keep" vs "discard" vs "conflict copy" do) lives in the controller and
 * the reconcile path, not here.
 */
export function ConflictBanner({
  onKeepMine,
  onDiscard,
  onSaveConflictCopy,
}: ConflictBannerProps) {
  return (
    <div className="flex items-center gap-3 px-3 py-2 bg-[color-mix(in_oklch,var(--sat-state-danger) 18%,transparent)] border-b border-[var(--sat-state-danger)] sat-type-body text-[var(--sat-text-primary)] shrink-0">
      <span className="flex-1 sat-type-compact leading-snug">
        File changed externally. Keep your edits, save a conflict copy, or discard?
      </span>
      <Button
        type="button"
        size="xs"
        onClick={onKeepMine}
        className="bg-[var(--sat-state-danger)] text-[var(--sat-text-inverse)] hover:opacity-90 border-transparent"
      >
        Keep mine
      </Button>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={onSaveConflictCopy}
        className="bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] hover:bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
      >
        Save conflict copy
      </Button>
      <Button
        type="button"
        size="xs"
        variant="outline"
        onClick={onDiscard}
        className="bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] hover:bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
      >
        Discard
      </Button>
    </div>
  );
}
