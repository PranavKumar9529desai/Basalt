import { useCallback, useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { IconHistory, IconSearch } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { Input } from "@workspace/ui/components/ui/input";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import { basename, dirname } from "@workspace/ui";
import type { RecoveryListStatus } from "../../types";

const ROW_HEIGHT = 36;
const ROW_HEIGHT_WITH_DIR = 48;

interface RecoveryFilePaneProps {
  open: boolean;
  filteredFiles: string[];
  status: RecoveryListStatus;
  error: string | null;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  selectedPath: string;
  onSelect: (path: string) => void;
  onRetry: () => void;
  onClose: () => void;
  vaultName?: string | null;
}

/** Files with recovery history, virtualized over the full list. */
export function RecoveryFilePane({
  open,
  filteredFiles,
  status,
  error,
  searchQuery,
  onSearchQueryChange,
  selectedPath,
  onSelect,
  onRetry,
  onClose,
  vaultName,
}: RecoveryFilePaneProps) {
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [focusIndex, setFocusIndex] = useState<number | null>(null);

  const rowVirtualizer = useVirtualizer({
    count: filteredFiles.length,
    getScrollElement: () => listRef.current,
    estimateSize: (index) =>
      dirname(filteredFiles[index] ?? "") ? ROW_HEIGHT_WITH_DIR : ROW_HEIGHT,
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 4,
    initialRect: { width: 260, height: 420 },
  });

  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);

  const focusRow = useCallback(
    (index: number) => {
      const clamped = Math.max(0, Math.min(index, filteredFiles.length - 1));
      rowVirtualizer.scrollToIndex(clamped, { align: "auto" });
      setFocusIndex(clamped);
    },
    [filteredFiles.length, rowVirtualizer],
  );

  // Rows mount on a later render than the scroll request; focus once the row
  // the user asked for is actually in the DOM.
  useEffect(() => {
    if (focusIndex === null) return;
    const row = listRef.current?.querySelector<HTMLButtonElement>(
      `[data-file-index="${focusIndex}"]`,
    );
    if (!row) return;
    row.focus();
    setFocusIndex(null);
  }, [focusIndex]);

  const selectedVisible =
    selectedPath !== "" && filteredFiles.includes(selectedPath);
  useEffect(() => {
    if (!selectedVisible) return;
    rowVirtualizer.scrollToIndex(filteredFiles.indexOf(selectedPath), {
      align: "auto",
    });
  }, [selectedPath, selectedVisible, filteredFiles, rowVirtualizer]);

  return (
    <aside
      aria-label="Notes with recovery history"
      data-recovery-pane="files"
      data-status={status}
      className="flex w-[260px] shrink-0 flex-col border-r border-[var(--sat-layout-border)]"
    >
      <div className="flex shrink-0 items-center justify-between px-3 pt-2 pb-1">
        <span className="sat-type-label font-medium text-[var(--sat-text-muted)]">
          Notes
        </span>
        {status === "ready" && (
          <span className="sat-type-micro tabular-nums text-[var(--sat-text-faint)]">
            {filteredFiles.length}
          </span>
        )}
      </div>

      <div className="border-b border-[var(--sat-layout-border)] p-2">
        <div className="relative">
          <IconSearch
            size={14}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--sat-text-muted)]"
          />
          <Input
            ref={searchRef}
            value={searchQuery}
            onChange={(event) => onSearchQueryChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                if (filteredFiles.length > 0) focusRow(0);
              } else if (event.key === "Escape" && searchQuery) {
                event.stopPropagation();
                onSearchQueryChange("");
              }
            }}
            placeholder="Search notes"
            aria-label="Search notes with recovery history"
            className="h-8 pl-8 sat-type-compact"
          />
        </div>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-1 basalt-slim-scroll">
        {status === "loading" && (
          <div className="flex items-center gap-2 p-2 text-[var(--sat-text-muted)]">
            <Spinner size="sm" label="Loading notes" />
            <span className="sat-type-compact">Loading notes…</span>
          </div>
        )}
        {status === "error" && (
          <div className="space-y-2 p-2">
            <p className="sat-type-compact text-destructive">{error}</p>
            <Button variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
          </div>
        )}
        {status === "ready" && filteredFiles.length === 0 && (
          <EmptyState
            icon={<IconHistory size={22} />}
            title={searchQuery.trim() === "" ? "No history yet" : "No matches"}
            description={
              searchQuery.trim() === ""
                ? vaultName
                  ? `Versions of notes in “${vaultName}” appear here after you edit or delete one.`
                  : "Versions appear here after you edit or delete a note."
                : `No note matches “${searchQuery.trim()}”.`
            }
            actions={
              searchQuery.trim() === "" ? (
                <Button variant="outline" size="sm" onClick={onClose}>
                  Close
                </Button>
              ) : undefined
            }
          />
        )}
        {status === "ready" && filteredFiles.length > 0 && (
          <div
            style={{ height: rowVirtualizer.getTotalSize(), position: "relative" }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const path = filteredFiles[virtualRow.index];
              const dir = dirname(path);
              return (
                <div
                  key={path}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  <Button
                    type="button"
                    data-file-row
                    data-file-index={virtualRow.index}
                    variant="ghost"
                    onClick={() => onSelect(path)}
                    onKeyDown={(event) => {
                      if (event.key === "ArrowDown") {
                        event.preventDefault();
                        focusRow(virtualRow.index + 1);
                      } else if (event.key === "ArrowUp") {
                        event.preventDefault();
                        if (virtualRow.index === 0) {
                          searchRef.current?.focus();
                        } else {
                          focusRow(virtualRow.index - 1);
                        }
                      }
                    }}
                    aria-current={path === selectedPath ? "true" : undefined}
                    className={`h-full w-full flex-col items-start justify-center gap-0.5 rounded-[var(--sat-radius-sm)] px-2 py-1.5 text-left ${
                      path === selectedPath
                        ? "bg-[var(--sat-surface-3)] text-[var(--sat-text-primary)]"
                        : "text-[var(--sat-text-secondary)]"
                    }`}
                  >
                    <span className="w-full truncate sat-type-compact">
                      {basename(path)}
                    </span>
                    {dir && (
                      <span className="w-full truncate sat-type-micro text-[var(--sat-text-muted)]">
                        {dir}
                      </span>
                    )}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
}
