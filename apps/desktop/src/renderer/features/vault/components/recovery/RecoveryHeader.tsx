import { IconCopy, IconRotate, IconX } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { Switch } from "@workspace/ui/components/ui/switch";

interface RecoveryHeaderProps {
  selectedName: string | null;
  selectedDir: string;
  vaultName?: string | null;
  hasOlderVersion: boolean;
  showDiff: boolean;
  onShowDiffChange: (value: boolean) => void;
  copyDisabled: boolean;
  copied: boolean;
  onCopy: () => void;
  restoreDisabled: boolean;
  isRestoring: boolean;
  onRestore: () => void;
  onClose: () => void;
}

/** Dialog title row: note identity, change toggle, copy, restore, close. */
export function RecoveryHeader({
  selectedName,
  selectedDir,
  vaultName,
  hasOlderVersion,
  showDiff,
  onShowDiffChange,
  copyDisabled,
  copied,
  onCopy,
  restoreDisabled,
  isRestoring,
  onRestore,
  onClose,
}: RecoveryHeaderProps) {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-[var(--sat-layout-border)] px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="truncate sat-type-body font-medium text-[var(--sat-text-primary)]">
          {selectedName ?? "File recovery"}
        </div>
        <div className="truncate sat-type-micro text-[var(--sat-text-muted)]">
          {selectedName ? selectedDir : (vaultName ?? "This vault")}
        </div>
      </div>
      {hasOlderVersion ? (
        <div className="flex shrink-0 items-center gap-1.5 sat-type-compact text-[var(--sat-text-secondary)]">
          <span id="recovery-show-changes" className="sat-type-compact">
            Show changes
          </span>
          <Switch.Root
            checked={showDiff}
            onCheckedChange={onShowDiffChange}
            aria-labelledby="recovery-show-changes"
            aria-label="Show changes"
          >
            <Switch.Thumb />
          </Switch.Root>
        </div>
      ) : selectedName ? (
        <span className="shrink-0 sat-type-compact text-[var(--sat-text-faint)]">
          No earlier version
        </span>
      ) : null}
      <Button
        variant="outline"
        size="sm"
        disabled={copyDisabled}
        onClick={onCopy}
        className="gap-1.5"
      >
        <IconCopy size={14} />
        {copied ? "Copied" : "Copy"}
      </Button>
      <Button
        variant="sat-primary"
        size="sm"
        disabled={restoreDisabled}
        onClick={onRestore}
        className="gap-1.5"
      >
        <IconRotate size={14} />
        {isRestoring ? "Restoring…" : "Restore"}
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={onClose}
        aria-label="Close"
      >
        <IconX size={16} />
      </Button>
    </div>
  );
}
