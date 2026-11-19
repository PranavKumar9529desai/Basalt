import { useCallback, useEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { IconHistory, IconSearch, IconX } from "@tabler/icons-react";
import { Badge } from "@workspace/ui/components/ui/badge";
import { Button } from "@workspace/ui/components/ui/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { Input } from "@workspace/ui/components/ui/input";
import { Skeleton } from "@workspace/ui/components/ui/skeleton";
import { basename, dirname } from "@workspace/ui";
import type { RecoveryListStatus } from "../../types";

const ROW_HEIGHT = 40;
const SKELETON_ROWS = 8;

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

/** Recovered notes, virtualized over the full list. */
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
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 4,
    initialRect: { width: 280, height: 420 },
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

  const trimmedQuery = searchQuery.trim();

  return (
    <aside
      aria-label="Recovered notes"
      data-recovery-pane="files"
      data-status={status}
      className="flex w-full min-w-0 flex-col border-r border-[var(--sat-layout-border)]"
    >
      <div className="flex h-9 shrink-0 items-center justify-between px-3">
        <span className="sat-type-label font-medium text-[var(--sat-text-muted)]">
          Recovered notes
        </span>
        {status === "ready" && (
          <Badge variant="outline" className="tabular-nums">
            {filteredFiles.length}
          </Badge>
        )}
      </div>

      <div className="border-b border-[var(--sat-layout-border)] px-2 pb-2">
        <div className="relative">
          <IconSearch
            size={14}
            aria-hidden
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
            placeholder="Filter notes"
            aria-label="Filter recovered notes"
            className="h-8 pr-8 pl-8 sat-type-compact"
          />
          {searchQuery && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Clear filter"
              className="absolute top-1/2 right-1 -translate-y-1/2 text-[var(--sat-text-muted)]"
              onClick={() => {
                onSearchQueryChange("");
                searchRef.current?.focus();
              }}
            >
              <IconX size={12} />
            </Button>
          )}
        </div>
      </div>

      <div
        ref={listRef}
        className="basalt-slim-scroll min-h-0 flex-1 overflow-y-auto p-1"
      >
        {status === "loading" && (
          <output
            aria-label="Loading notes"
            className="block space-y-1 p-1"
          >
            {Array.from({ length: SKELETON_ROWS }, (_, index) => (
              <Skeleton key={index} className="h-8 w-full" />
            ))}
          </output>
        )}
        {status === "error" && (
          <EmptyState
            title="Couldn't load notes"
            description={error ?? "Recovery history is unavailable right now."}
            actions={
              <Button variant="outline" size="sm" onClick={onRetry}>
                Try again
              </Button>
            }
          />
        )}
        {status === "ready" && filteredFiles.length === 0 && (
          <EmptyState
            icon={<IconHistory size={22} />}
            title={trimmedQuery === "" ? "No recovery history yet" : "No matches"}
            description={
              trimmedQuery === ""
                ? vaultName
                  ? `Versions of notes in “${vaultName}” appear here after you edit or delete one.`
                  : "Versions appear here after you edit or delete a note."
                : `No note matches “${trimmedQuery}”.`
            }
            actions={
              trimmedQuery === "" ? (
                <Button variant="outline" size="sm" onClick={onClose}>
                  Close
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onSearchQueryChange("")}
                >
                  Clear filter
                </Button>
              )
            }
          />
        )}
        {status === "ready" && filteredFiles.length > 0 && (
          <ul
            aria-label="Recovered notes"
            className="relative m-0 list-none p-0"
            style={{ height: rowVirtualizer.getTotalSize() }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const path = filteredFiles[virtualRow.index];
              const dir = dirname(path);
              const isSelected = path === selectedPath;
              return (
                <li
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
                    variant={isSelected ? "secondary" : "ghost"}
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
                      } else if (event.key === "Home") {
                        event.preventDefault();
                        focusRow(0);
                      } else if (event.key === "End") {
                        event.preventDefault();
                        focusRow(filteredFiles.length - 1);
                      }
                    }}
                    aria-current={isSelected ? "true" : undefined}
                    className="h-10 w-full items-center justify-start gap-2 overflow-hidden rounded-[var(--sat-radius-sm)] px-2 text-left"
                  >
                    <span className="min-w-0 shrink truncate sat-type-compact text-[var(--sat-text-primary)]">
                      {basename(path)}
                    </span>
                    {dir && (
                      <span className="min-w-0 truncate sat-type-micro text-[var(--sat-text-muted)]">
                        {dir}
                      </span>
                    )}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
