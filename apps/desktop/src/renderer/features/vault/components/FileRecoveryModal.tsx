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
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/ui/tabs";
import {
  basename,
  dirname,
  formatAbsoluteTimestamp,
} from "@workspace/ui";
import { useFileRecovery } from "../hooks/useFileRecovery";
import { FileRecoveryPreview } from "./FileRecoveryPreview";
import { RecoveryDetailHeader } from "./recovery/RecoveryDetailHeader";
import { RecoveryFilePane } from "./recovery/RecoveryFilePane";

export interface FileRecoveryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPath?: string | null;
  onRestored?: (path: string) => void;
  /** Current vault, so the dialog states which history it is showing. */
  vaultName?: string | null;
}

/**
 * File recovery: recovered notes on the left, the selected note's version
 * picker and content (or changes) on the right. Selecting a note selects its
 * newest version.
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
    restoreSelected,
  } = useFileRecovery(open, initialPath);

  const [copied, setCopied] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  // A note without an older version has nothing to compare; leave the
  // Changes tab disabled instead of keeping a blank panel selected.
  useEffect(() => {
    if (!hasOlderVersion) setShowDiff(false);
  }, [hasOlderVersion, setShowDiff]);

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
  const view = showDiff ? "changes" : "content";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-recovery-root
        className="flex h-[min(760px,86vh)] w-[min(980px,94vw)] max-w-none flex-col gap-0 overflow-hidden rounded-[var(--sat-radius-lg)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-0 shadow-[var(--sat-shadow-lg)] sm:max-w-none"
      >
        <DialogHeader className="shrink-0 gap-0.5 border-b border-[var(--sat-layout-border)] py-3 pr-12 pl-4">
          <DialogTitle className="sat-type-title">File recovery</DialogTitle>
          <DialogDescription className="truncate">
            {vaultName
              ? `Recover an earlier version of a note in “${vaultName}”.`
              : "Recover an earlier version of a note from this vault."}
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 flex-1 grid-cols-[minmax(220px,280px)_minmax(0,1fr)]">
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
            onClose={() => onOpenChange(false)}
            vaultName={vaultName}
          />

          <Tabs
            value={view}
            onValueChange={(value) => setShowDiff(value === "changes")}
            className="flex min-h-0 min-w-0 flex-1 flex-col gap-0 data-horizontal:flex-col"
          >
            <RecoveryDetailHeader
              selectedName={selectedName}
              selectedDir={selectedDir}
              vaultName={vaultName}
              versions={versions}
              versionsLoading={versionsStatus === "loading"}
              selectedTimestamp={selectedTimestamp}
              onSelectVersion={selectVersion}
              copyDisabled={preview.status !== "ready"}
              copied={copied}
              onCopy={handleCopy}
              restoreDisabled={restoreDisabled}
              isRestoring={isRestoring}
              onRestore={() => setConfirmRestore(true)}
              viewTabs={
                <TabsList variant="line">
                  <TabsTrigger value="content">Content</TabsTrigger>
                  <TabsTrigger value="changes" disabled={!hasOlderVersion}>
                    Changes
                  </TabsTrigger>
                </TabsList>
              }
            />

            {restoreError && (
              <output
                role="alert"
                className="block shrink-0 truncate border-b border-[var(--sat-layout-border)] px-3 py-1.5 sat-type-compact text-destructive"
              >
                {restoreError}
              </output>
            )}

            <TabsContent
              value="content"
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <FileRecoveryPreview
                preview={preview}
                showDiff={false}
                diff={diff}
                hasSelection={Boolean(selectedPath)}
                vaultName={vaultName}
                versionsStatus={versionsStatus}
                versionsError={versionsError}
                onRetryVersions={retryVersions}
                diffFrom={null}
                diffTo={null}
                onRetry={reloadPreview}
              />
            </TabsContent>
            <TabsContent
              value="changes"
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <FileRecoveryPreview
                preview={preview}
                showDiff
                diff={diff}
                hasSelection={Boolean(selectedPath)}
                vaultName={vaultName}
                versionsStatus={versionsStatus}
                versionsError={versionsError}
                onRetryVersions={retryVersions}
                diffFrom={previousVersion?.timestamp ?? null}
                diffTo={selectedTimestamp}
                onRetry={reloadPreview}
              />
            </TabsContent>
          </Tabs>
        </div>

        <ConfirmDialog
          open={confirmRestore}
          onOpenChange={setConfirmRestore}
          title="Restore this version?"
          description={
            selectedVersion && selectedPath
              ? selectedVersion.reason === "deleted"
                ? `Recreate “${selectedName}” from ${formatAbsoluteTimestamp(
                    Number(selectedVersion.timestamp),
                  )}.`
                : `Replace “${selectedName}” with the version from ${formatAbsoluteTimestamp(
                    Number(selectedVersion.timestamp),
                  )}.`
              : ""
          }
          confirmLabel="Restore"
          isLoading={isRestoring}
          onConfirm={async () => {
            const ok = await restoreSelected();
            setConfirmRestore(false);
            if (ok) {
              onRestored?.(selectedPath);
              onOpenChange(false);
            }
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
