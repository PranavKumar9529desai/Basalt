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
import { Popover, PopoverContent } from "@workspace/ui/components/ui/popover";
import { ScrollArea } from "@workspace/ui/components/ui/scroll-area";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import { Switch } from "@workspace/ui/components/ui/switch";
import {
  basename,
  dirname,
  formatAbsoluteTimestamp,
  formatSize,
} from "@workspace/ui";
import { useFileRecovery } from "../hooks/useFileRecovery";
import { FileRecoveryPreview } from "./FileRecoveryPreview";

export interface FileRecoveryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPath?: string | null;
  onRestored?: (path: string) => void;
}

export function FileRecoveryModal({
  open,
  onOpenChange,
  initialPath,
  onRestored,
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

  const [pickerOpen, setPickerOpen] = useState(true);
  const [copied, setCopied] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const fileListRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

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
            Restore an earlier version of a note from this vault.
          </DialogDescription>
        </DialogHeader>

        <div className="flex shrink-0 items-stretch border-b border-[var(--sat-layout-border)]">
          <div className="w-[280px] shrink-0 border-r border-[var(--sat-layout-border)] p-2">
            <div className="relative">
              <IconSearch
                size={14}
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--sat-text-muted)]"
              />
              <Input
                ref={searchRef}
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                onFocus={() => setPickerOpen(true)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    focusFileRow(0);
                  } else if (event.key === "Escape") {
                    setPickerOpen(false);
                  }
                }}
                placeholder="Search files"
                aria-label="Search files with versions"
                aria-expanded={pickerOpen}
                className="h-8 pl-8 sat-type-compact"
              />
            </div>
          </div>
          <div className="min-w-0 flex-1 px-3 py-1.5">
            <div className="truncate sat-type-body font-medium text-[var(--sat-text-primary)]">
              {selectedName ?? "File recovery"}
            </div>
            {selectedDir && (
              <div className="truncate sat-type-micro text-[var(--sat-text-muted)]">
                {selectedDir}
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 px-3">
            {hasOlderVersion ? (
              <div className="flex items-center gap-1.5 sat-type-compact text-[var(--sat-text-secondary)]">
                <span
                  id="recovery-show-changes"
                  className="hidden lg:inline"
                >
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
            ) : (
              <span className="sat-type-compact text-[var(--sat-text-faint)]">
                No earlier version
              </span>
            )}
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
        </div>

        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[280px] shrink-0 flex-col border-r border-[var(--sat-layout-border)]">
            <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
              <PopoverContent
                anchor={searchRef}
                align="start"
                sideOffset={2}
                className="w-[280px] p-1"
              >
                <div ref={fileListRef}>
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
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={retryLists}
                      >
                        Try again
                      </Button>
                    </div>
                  )}
                  {filesStatus !== "error" &&
                    filteredFiles.map((path, index) => (
                      <Button
                        key={path}
                        type="button"
                        data-file-row
                        variant="ghost"
                        onClick={() => {
                          setSelectedPath(path);
                          setSearchQuery("");
                          setPickerOpen(false);
                        }}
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
                        aria-current={
                          path === selectedPath ? "true" : undefined
                        }
                        className={`h-auto w-full justify-start rounded-[var(--sat-radius-sm)] px-2 py-1.5 text-left sat-type-compact ${
                          path === selectedPath
                            ? "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
                            : "text-[var(--sat-text-secondary)]"
                        }`}
                      >
                        <span className="truncate">{basename(path)}</span>
                        {dirname(path) && (
                          <span className="truncate pl-4 sat-type-micro text-[var(--sat-text-muted)]">
                            {dirname(path)}
                          </span>
                        )}
                      </Button>
                    ))}
                  {filesStatus === "ready" && filteredFiles.length === 0 && (
                    <p className="p-2 sat-type-compact text-[var(--sat-text-muted)]">
                      No files with versions.
                    </p>
                  )}
                </div>
              </PopoverContent>
            </Popover>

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
                        {formatAbsoluteTimestamp(Number(version.timestamp))}
                      </span>
                      <span className="flex items-center gap-1.5 sat-type-micro text-[var(--sat-text-muted)]">
                        {formatSize(version.size_bytes)}
                        {changeSummary}
                      </span>
                    </Button>
                  );
                })}
              </div>
            </ScrollArea>
          </aside>

          <section className="flex min-w-0 flex-1 flex-col">
            {(restoreError || restoredAt) && (
              <output
                className={`block shrink-0 border-b border-[var(--sat-layout-border)] px-3 py-1.5 sat-type-compact ${
                  restoreError
                    ? "text-destructive"
                    : "text-[var(--sat-text-secondary)]"
                }`}
              >
                {restoreError ??
                  "Restored. A new version was added to the timeline."}
              </output>
            )}

            <FileRecoveryPreview
              preview={preview}
              showDiff={showDiff}
              diff={diff}
              hasSelection={Boolean(selectedPath)}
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
              ? `This replaces the current content of ${selectedPath} with the version from ${formatAbsoluteTimestamp(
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
