import type { FC } from "react";
import {
  IconHistory,
  IconSearch,
  IconX,
  IconRotate,
  IconFileText,
  IconClock,
} from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { Input } from "@workspace/ui/components/ui/input";
import { ScrollArea } from "@workspace/ui/components/ui/scroll-area";
import { Badge } from "@workspace/ui/components/ui/badge";
import { basename } from "@workspace/ui";
import { useFileRecovery } from "../hooks/useFileRecovery";

export interface FileRecoveryModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPath?: string | null;
  onRestored?: (path: string) => void;
}

export const FileRecoveryModal: FC<FileRecoveryModalProps> = ({
  open,
  onOpenChange,
  initialPath,
  onRestored,
}) => {
  const {
    filteredPaths,
    selectedPath,
    setSelectedPath,
    searchQuery,
    setSearchQuery,
    files,
    selectedFile,
    setSelectedFile,
    previewContent,
    isLoading,
    isRestoring,
    restoreDeletedFile,
  } = useFileRecovery(open, initialPath);

  const handleRestore = async () => {
    if (!selectedPath || !selectedFile || previewContent === null) return;
    const ok = await restoreDeletedFile(selectedPath, selectedFile.timestamp);
    if (ok) {
      onRestored?.(selectedPath);
      onOpenChange(false);
    }
  };

  const formatTimestamp = (ts: number) => {
    const d = new Date(ts);
    const now = new Date();
    const isToday = d.toDateString() === now.toDateString();
    const timeStr = d.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    if (isToday) {
      return `Today at ${timeStr}`;
    }
    return `${d.toLocaleDateString([], { month: "short", day: "numeric" })} • ${timeStr}`;
  };

  const formatPathDisplay = (fullPath: string) => {
    const name = basename(fullPath);
    const dir = fullPath.slice(
      0,
      Math.max(0, fullPath.length - name.length - 1),
    );
    return { name, dir };
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        overlayClassName="bg-[color-mix(in_srgb,var(--sat-text-inverse)_40%,transparent)]"
        showCloseButton={false}
        aria-label="File Recovery"
        className="flex h-[82vh] w-[88vw] min-h-[520px] min-w-[780px] max-w-[1140px] flex-col overflow-hidden rounded-xl border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] p-0 shadow-2xl sm:max-w-none"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--sat-surface-2)] text-[var(--sat-text-primary)] border border-[var(--sat-layout-border)]">
              <IconHistory size={18} />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[var(--sat-text-primary)]">
                File Recovery
              </h2>
              <p className="text-xs text-[var(--sat-text-secondary)]">
                Recover deleted notes from this vault
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onOpenChange(false)}
            aria-label="Close"
            className="text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
          >
            <IconX size={16} />
          </Button>
        </div>

        {/* 3-Column Content Body */}
        <div className="flex flex-1 min-h-0 bg-[var(--sat-surface-base)]">
          {/* Column 1: Notes List */}
          <div className="w-64 border-r border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] flex flex-col shrink-0">
            <div className="p-3 border-b border-[var(--sat-layout-border)]">
              <div className="relative">
                <IconSearch
                  size={14}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--sat-text-muted)] pointer-events-none"
                />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter notes..."
                  className="h-8 pl-8 text-xs bg-[var(--sat-surface-2)] border-[var(--sat-layout-border)] focus-visible:ring-1"
                />
              </div>
            </div>
            <div className="px-3 py-2 text-[10px] font-semibold text-[var(--sat-text-secondary)] uppercase tracking-wider flex items-center justify-between border-b border-[var(--sat-layout-border)]/50">
              <span>Deleted notes</span>
              <span className="text-[var(--sat-text-muted)] font-mono">
                {filteredPaths.length}
              </span>
            </div>
            <ScrollArea className="flex-1 min-h-0">
              <div className="p-1.5 space-y-0.5">
                {filteredPaths.map((p) => {
                  const { name, dir } = formatPathDisplay(p);
                  const isSelected = selectedPath === p;
                  return (
                    <Button
                      key={p}
                      type="button"
                      variant="ghost"
                      onClick={() => setSelectedPath(p)}
                      className={`w-full justify-start h-auto py-2 px-2.5 text-xs flex flex-col items-start gap-0.5 rounded-md transition-all text-left ${
                        isSelected
                          ? "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)] font-medium border-l-2 border-[var(--sat-accent-primary)] shadow-xs"
                          : "text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)]"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 w-full">
                        <IconFileText
                          size={13}
                          className="shrink-0 opacity-70"
                        />
                        <span className="truncate flex-1 font-medium">
                          {name}
                        </span>
                      </div>
                      {dir && (
                        <span className="text-[10px] text-[var(--sat-text-muted)] truncate w-full pl-5">
                          {dir}
                        </span>
                      )}
                    </Button>
                  );
                })}
                {filteredPaths.length === 0 && (
                  <div className="p-4 text-xs text-[var(--sat-text-muted)] italic text-center">
                    No deleted notes available.
                  </div>
                )}
              </div>
            </ScrollArea>
          </div>

          {/* Column 2: Deletion Records */}
          <div className="w-72 border-r border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] flex flex-col shrink-0">
            <div className="px-3 py-2.5 text-[10px] font-semibold text-[var(--sat-text-secondary)] uppercase tracking-wider flex items-center justify-between border-b border-[var(--sat-layout-border)]">
              <span>Deletion records</span>
              <span className="text-[var(--sat-text-muted)] font-mono">
                {files.length}
              </span>
            </div>
            <ScrollArea className="flex-1 min-h-0">
              <div className="p-2 space-y-1">
                {files.map((file) => {
                  const isSelected = selectedFile?.timestamp === file.timestamp;
                  return (
                    <Button
                      key={file.timestamp}
                      type="button"
                      variant="ghost"
                      onClick={() => setSelectedFile(file)}
                      className={`w-full justify-start h-auto py-2 px-2.5 text-xs flex flex-col items-start gap-1 rounded-md transition-all text-left border ${
                        isSelected
                          ? "bg-[var(--sat-surface-3)] border-[var(--sat-accent-primary)]/50 shadow-xs ring-1 ring-[var(--sat-accent-primary)]/30 text-[var(--sat-text-primary)]"
                          : "border-transparent text-[var(--sat-text-secondary)] hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-primary)]"
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className="font-medium text-[var(--sat-text-primary)] flex items-center gap-1">
                          <IconClock size={12} className="opacity-60" />
                          {formatTimestamp(file.timestamp)}
                        </span>
                        <Badge
                          variant="outline"
                          className="text-[9px] px-1 py-0 uppercase tracking-wider font-mono text-[var(--sat-text-muted)]"
                        >
                          Deleted
                        </Badge>
                      </div>
                      <span className="text-[10px] text-[var(--sat-text-muted)] pl-4">
                        {(file.size_bytes / 1024).toFixed(1)} KB (
                        {file.size_bytes.toLocaleString()} bytes)
                      </span>
                    </Button>
                  );
                })}
                {files.length === 0 && (
                  <div className="p-6 text-xs text-[var(--sat-text-muted)] italic text-center">
                    {isLoading ? "Loading deleted files..." : "No deleted files yet."}
                  </div>
                )}
              </div>
            </ScrollArea>
          </div>

          {/* Column 3: Deleted Note Preview */}
          <div className="flex-1 flex flex-col min-w-0 bg-[var(--sat-surface-base)]">
            <div className="px-5 py-2.5 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs font-semibold text-[var(--sat-text-primary)] truncate">
                  {selectedPath ? basename(selectedPath) : "Preview"}
                </span>
                {selectedFile && (
                  <Badge
                    variant="secondary"
                    className="text-[10px] px-1.5 py-0"
                  >
                    Deleted
                  </Badge>
                )}
              </div>
              {selectedFile && (
                <span className="text-xs text-[var(--sat-text-muted)] shrink-0 font-mono">
                  {new Date(selectedFile.timestamp).toLocaleString()}
                </span>
              )}
            </div>
            <ScrollArea className="flex-1 min-h-0">
              {previewContent !== null ? (
                <div className="p-5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words text-[var(--sat-text-primary)] select-text">
                  {previewContent}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center gap-2 p-8 text-center text-[var(--sat-text-muted)]">
                  <IconFileText size={32} className="opacity-40" />
                  <p className="text-xs italic">
                    {selectedFile
                      ? "Loading preview..."
                      : "Select a deleted note to preview contents"}
                  </p>
                </div>
              )}
            </ScrollArea>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] flex items-center justify-between shrink-0">
          <div className="text-xs text-[var(--sat-text-muted)] flex items-center gap-2">
            {selectedFile && (
              <span>
                Deleted file size:{" "}
                <strong className="text-[var(--sat-text-primary)] font-medium">
                  {selectedFile.size_bytes.toLocaleString()} bytes
                </strong>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              disabled={
                !selectedFile || previewContent === null || isRestoring
              }
              onClick={handleRestore}
              className="gap-1.5"
            >
              <IconRotate size={14} />
              {isRestoring ? "Restoring..." : "Restore File"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
