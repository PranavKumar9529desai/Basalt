import { useCallback, useEffect, useState } from "react";
import { clipboard } from "@workspace/platform";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/ui/dialog";
import {
  basename,
  dirname,
  formatAbsoluteTimestamp,
} from "@workspace/ui";
import { useFileRecovery } from "../hooks/useFileRecovery";
import { FileRecoveryPreview } from "./FileRecoveryPreview";
import { RecoveryFilePane } from "./recovery/RecoveryFilePane";
import { RecoveryHeader } from "./recovery/RecoveryHeader";
import { RecoveryVersionPane } from "./recovery/RecoveryVersionPane";

export interface FileRecoveryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPath?: string | null;
  onRestored?: (path: string) => void;
  /** Current vault, so the dialog states which history it is showing. */
  vaultName?: string | null;
}

/**
 * File recovery: notes with snapshots on the left, the selected note's
 * timeline in the middle, the version's content or diff on the right.
 * Nothing is auto-selected unless the dialog was opened for a note.
 */
export function FileRecoveryModal({
  open,
  onOpenChange,
  initialPath,
  onRestored,
  vaultName,
}: FileRecoveryModalProps) {
  const {
    filteredFiles,
    filesStatus,
    filesError,
    searchQuery,
    setSearchQuery,
    selectedPath,
    setSelectedPath,
    retryFiles,
    versions,
    versionsStatus,
    versionsError,
    selectedVersion,
    selectedTimestamp,
    selectVersion,
    previousVersion,
    hasOlderVersion,
    retryVersions,
    preview,
    reloadPreview,
    showDiff,
    setShowDiff,
    diff,
    isRestoring,
    restoreError,
    restoredAt,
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
      await clipboard.writeText(preview.content);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }, [preview]);

  const selectedName = selectedPath ? basename(selectedPath) : null;
  const selectedDir = selectedPath ? dirname(selectedPath) : "";
  const restoreDisabled =
    (preview.status !== "ready" && preview.status !== "empty") ||
    isRestoring ||
    !selectedTimestamp;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-recovery-root
        showCloseButton={false}
        className="flex h-[82vh] max-h-[820px] min-h-[420px] w-[min(1100px,96vw)] max-w-none flex-col gap-0 overflow-hidden rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-0 shadow-[var(--sat-shadow-lg)] sm:max-w-none"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>File recovery</DialogTitle>
          <DialogDescription>
            {vaultName
              ? `Restore an earlier version of a note in “${vaultName}”.`
              : "Restore an earlier version of a note from this vault."}
          </DialogDescription>
        </DialogHeader>

        <RecoveryHeader
          selectedName={selectedName}
          selectedDir={selectedDir}
          vaultName={vaultName}
          hasOlderVersion={hasOlderVersion}
          showDiff={showDiff}
          onShowDiffChange={setShowDiff}
          copyDisabled={preview.status !== "ready"}
          copied={copied}
          onCopy={handleCopy}
          restoreDisabled={restoreDisabled}
          isRestoring={isRestoring}
          onRestore={() => setConfirmRestore(true)}
          onClose={() => onOpenChange(false)}
        />

        <div className="flex min-h-0 flex-1">
          <RecoveryFilePane
            open={open}
            filteredFiles={filteredFiles}
            status={filesStatus}
            error={filesError}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            selectedPath={selectedPath}
            onSelect={setSelectedPath}
            onRetry={retryFiles}
            vaultName={vaultName}
          />

          <RecoveryVersionPane
            versions={versions}
            status={versionsStatus}
            error={versionsError}
            selectedTimestamp={selectedTimestamp}
            onSelect={selectVersion}
            onRetry={retryVersions}
          />

          <section
            data-recovery-pane="preview"
            data-status={preview.status}
            className="flex min-w-0 flex-1 flex-col"
          >
            {(restoreError || restoredAt) && (
              <output
                className={`block shrink-0 truncate border-b border-[var(--sat-layout-border)] px-3 py-1.5 sat-type-compact ${
                  restoreError
                    ? "text-destructive"
                    : "text-[var(--sat-text-secondary)]"
                }`}
              >
                {restoreError ??
                  (selectedPath ? `Restored to ${selectedPath}.` : "Restored.")}
              </output>
            )}

            <FileRecoveryPreview
              preview={preview}
              showDiff={showDiff}
              diff={diff}
              hasSelection={Boolean(selectedPath)}
              vaultName={vaultName}
              diffFrom={previousVersion?.timestamp ?? null}
              diffTo={selectedTimestamp}
              onRetry={reloadPreview}
            />
          </section>
        </div>

        <ConfirmDialog
          open={confirmRestore}
          onOpenChange={setConfirmRestore}
          title="Restore this version?"
          description={
            selectedVersion
              ? selectedVersion.reason === "deleted"
                ? `This recreates ${selectedPath} from ${formatAbsoluteTimestamp(
                    Number(selectedVersion.timestamp),
                  )}.`
                : `This replaces the current content of ${selectedPath} with the version from ${formatAbsoluteTimestamp(
                    Number(selectedVersion.timestamp),
                  )}.`
              : ""
          }
          confirmLabel="Restore"
          isLoading={isRestoring}
          onConfirm={async () => {
            const ok = await restoreSelected();
            setConfirmRestore(false);
            if (ok) onRestored?.(selectedPath);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
