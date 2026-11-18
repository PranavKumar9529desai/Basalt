import { useCallback, useEffect, useRef, useState } from "react";
import { IconCopy, IconRotate, IconSearch, IconX } from "@tabler/icons-react";
import { clipboard } from "@workspace/platform";
import { Button } from "@workspace/ui/components/ui/button";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/ui/dialog";
import { Input } from "@workspace/ui/components/ui/input";
import { ScrollArea } from "@workspace/ui/components/ui/scroll-area";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import { Switch } from "@workspace/ui/components/ui/switch";
import {
  basename,
  dirname,
  formatAbsoluteTimestamp,
  formatRelativeTimestamp,
  formatSize,
} from "@workspace/ui";
import { useFileRecovery } from "../hooks/useFileRecovery";
import { FileRecoveryPreview } from "./FileRecoveryPreview";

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
    searchQuery,
    setSearchQuery,
    selectedPath,
    setSelectedPath,
    filesStatus,
    filesError,
    versions,
    versionsStatus,
    versionsError,
    selectedVersion,
    selectedTimestamp,
    selectVersion,
    previousVersion,
    hasOlderVersion,
    preview,
    reloadPreview,
    showDiff,
    setShowDiff,
    diff,
    isRestoring,
    restoreError,
    restoredAt,
    restoreSelected,
    retryLists,
  } = useFileRecovery(open, initialPath);

  const [copied, setCopied] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const fileListRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  // Typing filters immediately; the list is the primary surface.
  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  const focusFileRow = useCallback((index: number) => {
    const rows =
      fileListRef.current?.querySelectorAll<HTMLButtonElement>(
        "[data-file-row]",
      ) ?? [];
    rows[index]?.focus();
  }, []);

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

  const diffFrame = {
    from: previousVersion?.timestamp ?? null,
    to: selectedTimestamp,
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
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

        <div className="flex shrink-0 items-center gap-2 border-b border-[var(--sat-layout-border)] px-3 py-2">
          <div className="min-w-0 flex-1">
            <div className="truncate sat-type-body font-medium text-[var(--sat-text-primary)]">
              {selectedName ?? "File recovery"}
            </div>
            <div className="truncate sat-type-micro text-[var(--sat-text-muted)]">
              {selectedPath ? selectedDir : (vaultName ?? "This vault")}
            </div>
          </div>
          {hasOlderVersion ? (
            <div className="flex shrink-0 items-center gap-1.5 sat-type-compact text-[var(--sat-text-secondary)]">
              <span id="recovery-show-changes" className="sat-type-compact">
                Show changes
              </span>
              <Switch.Root
                checked={showDiff}
                onCheckedChange={setShowDiff}
                aria-labelledby="recovery-show-changes"
                aria-label="Show changes"
              >
                <Switch.Thumb />
              </Switch.Root>
            </div>
          ) : selectedPath ? (
            <span className="shrink-0 sat-type-compact text-[var(--sat-text-faint)]">
              No earlier version
            </span>
          ) : null}
          <Button
            variant="outline"
            size="sm"
            disabled={preview.status !== "ready"}
            onClick={handleCopy}
            className="gap-1.5"
          >
            <IconCopy size={14} />
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button
            variant="sat-primary"
            size="sm"
            disabled={restoreDisabled}
            onClick={() => setConfirmRestore(true)}
            className="gap-1.5"
          >
            <IconRotate size={14} />
            {isRestoring ? "Restoring…" : "Restore"}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onOpenChange(false)}
            aria-label="Close"
          >
            <IconX size={16} />
          </Button>
        </div>

        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[260px] shrink-0 flex-col border-r border-[var(--sat-layout-border)]">
            <div className="border-b border-[var(--sat-layout-border)] p-2">
              <div className="relative">
                <IconSearch
                  size={14}
                  className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--sat-text-muted)]"
                />
                <Input
                  ref={searchRef}
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      focusFileRow(0);
                    } else if (event.key === "Escape" && searchQuery) {
                      event.stopPropagation();
                      setSearchQuery("");
                    }
                  }}
                  placeholder="Search files"
                  aria-label="Search files with snapshots"
                  className="h-8 pl-8 sat-type-compact"
                />
              </div>
            </div>
            <div ref={fileListRef} className="min-h-0 flex-1 overflow-y-auto p-1">
              {filesStatus === "loading" && (
                <div className="flex items-center gap-2 p-2 text-[var(--sat-text-muted)]">
                  <Spinner size="sm" label="Loading files" />
                  <span className="sat-type-compact">Loading files…</span>
                </div>
              )}
              {filesStatus === "error" && (
                <div className="space-y-2 p-2">
                  <p className="sat-type-compact text-destructive">
                    {filesError}
                  </p>
                  <Button variant="outline" size="sm" onClick={retryLists}>
                    Try again
                  </Button>
                </div>
              )}
              {filesStatus === "ready" && filteredFiles.length === 0 && (
                <p className="p-2 sat-type-compact text-[var(--sat-text-muted)]">
                  {searchQuery.trim() === ""
                    ? vaultName
                      ? `No notes in “${vaultName}” have snapshots yet.`
                      : "No notes have snapshots yet."
                    : "No files match your search."}
                </p>
              )}
              {filteredFiles.map((path, index) => (
                <Button
                  key={path}
                  type="button"
                  data-file-row
                  variant="ghost"
                  onClick={() => setSelectedPath(path)}
                  onKeyDown={(
                    event: React.KeyboardEvent<HTMLButtonElement>,
                  ) => {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      focusFileRow(index + 1);
                    } else if (event.key === "ArrowUp") {
                      event.preventDefault();
                      if (index === 0) {
                        searchRef.current?.focus();
                      } else {
                        focusFileRow(index - 1);
                      }
                    }
                  }}
                  aria-current={path === selectedPath ? "true" : undefined}
                  className={`h-auto w-full flex-col items-start gap-0.5 rounded-[var(--sat-radius-sm)] px-2 py-1.5 text-left ${
                    path === selectedPath
                      ? "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
                      : "text-[var(--sat-text-secondary)]"
                  }`}
                >
                  <span className="w-full truncate sat-type-compact">
                    {basename(path)}
                  </span>
                  {dirname(path) && (
                    <span className="w-full truncate sat-type-micro text-[var(--sat-text-muted)]">
                      {dirname(path)}
                    </span>
                  )}
                </Button>
              ))}
            </div>
          </aside>

          <div className="flex w-[190px] shrink-0 flex-col border-r border-[var(--sat-layout-border)]">
            <ScrollArea className="min-h-0 flex-1">
              <div className="p-1">
                {versionsStatus === "loading" && (
                  <div className="flex items-center gap-2 p-2 text-[var(--sat-text-muted)]">
                    <Spinner size="sm" label="Loading versions" />
                    <span className="sat-type-compact">Loading versions…</span>
                  </div>
                )}
                {versionsStatus === "error" && (
                  <div className="space-y-2 p-2">
                    <p className="sat-type-compact text-destructive">
                      {versionsError}
                    </p>
                    <Button variant="outline" size="sm" onClick={retryLists}>
                      Try again
                    </Button>
                  </div>
                )}
                {versionsStatus === "ready" && versions.length === 0 && (
                  <p className="p-2 sat-type-compact text-[var(--sat-text-muted)]">
                    No versions for this note.
                  </p>
                )}
                {versions.map((version) => {
                  const changeSummary =
                    version.stats_valid &&
                    (version.added_lines > 0 || version.removed_lines > 0)
                      ? ` · +${version.added_lines} −${version.removed_lines}`
                      : "";
                  return (
                    <Button
                      key={version.timestamp}
                      type="button"
                      variant="ghost"
                      aria-current={
                        version.timestamp === selectedTimestamp
                          ? "true"
                          : undefined
                      }
                      onClick={() => selectVersion(version.timestamp)}
                      className={`h-auto w-full flex-col items-start gap-0.5 rounded-[var(--sat-radius-sm)] px-2 py-1.5 text-left ${
                        version.timestamp === selectedTimestamp
                          ? "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
                          : "text-[var(--sat-text-secondary)]"
                      }`}
                    >
                      <span className="sat-type-compact">
                        {formatRelativeTimestamp(Number(version.timestamp), {
                          includeSeconds: true,
                        })}
                      </span>
                      <span className="flex items-center gap-1 sat-type-micro text-[var(--sat-text-muted)]">
                        {formatSize(version.size_bytes)}
                        {changeSummary}
                      </span>
                    </Button>
                  );
                })}
              </div>
            </ScrollArea>
          </div>

          <section className="flex min-w-0 flex-1 flex-col">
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
              diffFrom={diffFrame.from}
              diffTo={diffFrame.to}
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
