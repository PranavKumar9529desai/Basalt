import { Icon } from "@workspace/ui/components/icons";
import { useCallback, useEffect, useState } from "react";
import { createClipboard } from "@workspace/platform";
import {
  getViewEndpoints,
} from "@workspace/views";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { Button } from "@workspace/ui/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
} from "@workspace/ui/components/ui/dialog";
import { Label } from "@workspace/ui/components/ui/label";
import { Switch } from "@workspace/ui/components/ui/switch";
import { label } from "@workspace/ui";
import { useFileRecovery } from "../hooks/useFileRecovery";
import { recoveryFileBadge } from "../lib/recovery";
import { FileRecoveryPreview } from "./FileRecoveryPreview";
import { RecoveryColumn } from "./recovery/RecoveryColumn";

export interface FileRecoveryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPath?: string | null;
  onRestored?: (path: string) => void;
}

/**
 * File recovery: the quick switcher over the vault on the left; picking a file
 * turns that column into its versions. The reader on the right shows the
 * selected version, with changes, copy, and restore on one toolbar row.
 */
export function FileRecoveryModal({
  open,
  onOpenChange,
  initialPath,
  onRestored,
}: FileRecoveryModalProps) {
  const {
    files,
    filesStatus,
    filesError,
    query,
    setQuery,
    selectedPath,
    setSelectedPath,
    retryFiles,
    versions,
    versionsStatus,
    selectedTimestamp,
    selectVersion,
    selectedVersion,
    previousVersion,
    preview,
    reloadPreview,
    showDiff,
    setShowDiff,
    diff,
    isRestoring,
    restoreError,
    restoreSelected,
  } = useFileRecovery(open, initialPath);

  const [copied, setCopied] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  const handleCopy = useCallback(async () => {
    if (preview.status !== "ready") return;
    try {
      await createClipboard(getViewEndpoints()).writeText(preview.content);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }, [preview]);

  const selectedName = selectedPath ? label(selectedPath) : "";
  const selectedBadge = selectedPath ? recoveryFileBadge(selectedPath) : null;
  const restoreDisabled =
    (preview.status !== "ready" && preview.status !== "empty") ||
    isRestoring ||
    !selectedTimestamp;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-recovery-root
        showCloseButton={false}
        className="grid h-[min(720px,86vh)] w-[min(1040px,94vw)] max-w-none grid-cols-[minmax(240px,300px)_minmax(0,1fr)] gap-0 overflow-hidden rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-0 shadow-[var(--sat-shadow-lg)] sm:max-w-none"
      >
        <RecoveryColumn
          files={files}
          filesStatus={filesStatus}
          filesError={filesError}
          query={query}
          onQueryChange={setQuery}
          selectedPath={selectedPath}
          onSelectPath={setSelectedPath}
          versions={versions}
          versionsStatus={versionsStatus}
          selectedTimestamp={selectedTimestamp}
          onSelectVersion={selectVersion}
          onRetryFiles={retryFiles}
        />

        <section className="flex min-h-0 min-w-0 flex-col">
          <div className="flex h-11 shrink-0 items-center gap-2 border-b border-[var(--sat-layout-border)] pr-2 pl-3">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="min-w-0 truncate sat-type-body text-[var(--sat-text-primary)]">
                {selectedName}
              </span>
              {selectedBadge && (
                <span className="shrink-0 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-2)] px-1.5 py-0.5 sat-type-micro text-[var(--sat-text-muted)]">
                  {selectedBadge}
                </span>
              )}
            </div>

            <Label
              htmlFor="recovery-show-changes"
              className="flex shrink-0 cursor-default items-center gap-2 sat-type-compact font-normal text-[var(--sat-text-muted)]"
            >
              Show changes
            </Label>
            <Switch.Root
              id="recovery-show-changes"
              checked={showDiff}
              onCheckedChange={setShowDiff}
            >
              <Switch.Thumb />
            </Switch.Root>

            <Button
              variant="outline"
              size="sm"
              disabled={preview.status !== "ready"}
              onClick={handleCopy}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={restoreDisabled}
              onClick={() => setConfirmRestore(true)}
            >
              {isRestoring ? "Restoring…" : "Restore"}
            </Button>

            <DialogClose render={<Button variant="ghost" size="icon-sm" />}>
              <Icon name="x" size={14} />
              <span className="sr-only">Close</span>
            </DialogClose>
          </div>

          {restoreError && (
            <output
              role="alert"
              className="block shrink-0 truncate border-b border-[var(--sat-layout-border)] px-3 py-1.5 sat-type-compact text-destructive"
            >
              {restoreError}
            </output>
          )}

          <FileRecoveryPreview
            preview={preview}
            showDiff={showDiff}
            diff={diff}
            diffFrom={previousVersion?.timestamp ?? null}
            diffTo={selectedTimestamp}
            onRetry={reloadPreview}
          />
        </section>

        <ConfirmDialog
          open={confirmRestore}
          onOpenChange={setConfirmRestore}
          title="Restore this version?"
          description={
            selectedVersion?.reason === "deleted"
              ? `Recreates “${selectedName}”.`
              : `Replaces “${selectedName}” with this version.`
          }
          confirmLabel="Restore"
          confirmText={
            selectedVersion?.reason === "deleted"
              ? `Recreates "${selectedName}"`
              : `Replaces "${selectedName}" with this earlier version`
          }
          onConfirm={async () => {
            const ok = await restoreSelected();
            // Keep the confirm open (and show the reason inline) when the
            // restore fails; a resolved action closes it on success.
            if (!ok) throw new Error("Restore failed");
            onRestored?.(selectedPath);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
