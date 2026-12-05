import { Icon } from "@workspace/ui/components/icons";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import { formatAbsoluteTimestamp, formatSize, label } from "@workspace/ui";
import { recoveryFileBadge } from "../../lib/recovery";
import type { RecoveryListStatus, RecoveryVersion } from "../../types";

const FILE_ROW_HEIGHT = 32;
const VERSION_ROW_HEIGHT = 48;

interface RecoveryColumnProps {
  files: string[];
  filesStatus: RecoveryListStatus;
  filesError: string | null;
  query: string;
  onQueryChange: (value: string) => void;
  selectedPath: string;
  onSelectPath: (path: string) => void;
  versions: RecoveryVersion[];
  versionsStatus: RecoveryListStatus;
  selectedTimestamp: string | null;
  onSelectVersion: (timestamp: string) => void;
  onRetryFiles: () => void;
}

/**
 * One column, two lists. It starts as the quick switcher over every file in
 * the vault; picking a file swaps the same list for that file's versions,
 * newest first, and typing again goes back to the files.
 */
export function RecoveryColumn({
  files,
  filesStatus,
  filesError,
  query,
  onQueryChange,
  selectedPath,
  onSelectPath,
  versions,
  versionsStatus,
  selectedTimestamp,
  onSelectVersion,
  onRetryFiles,
}: RecoveryColumnProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [cursor, setCursor] = useState(0);

  const inHistory = selectedPath !== "";
  const count = inHistory ? versions.length : files.length;
  const loading =
    (inHistory ? versionsStatus : filesStatus) === "loading" && count === 0;

  const rowVirtualizer = useVirtualizer({
    count,
    getScrollElement: () => listRef.current,
    estimateSize: () => (inHistory ? VERSION_ROW_HEIGHT : FILE_ROW_HEIGHT),
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 4,
    initialRect: { width: 260, height: 560 },
  });

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    setCursor(0);
    rowVirtualizer.scrollToIndex(0, { align: "auto" });
  }, [inHistory, query, rowVirtualizer]);

  const activeIndex = useMemo(() => {
    if (!inHistory || !selectedTimestamp) return cursor;
    const index = versions.findIndex(
      (version) => version.timestamp === selectedTimestamp,
    );
    return index >= 0 ? index : cursor;
  }, [inHistory, selectedTimestamp, versions, cursor]);

  useEffect(() => {
    if (activeIndex >= 0 && activeIndex < count) {
      rowVirtualizer.scrollToIndex(activeIndex, { align: "auto" });
    }
  }, [activeIndex, count, rowVirtualizer]);

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (count === 0) return;
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const next = Math.max(0, Math.min(activeIndex + delta, count - 1));
        setCursor(next);
        if (inHistory) {
          const version = versions[next];
          if (version) onSelectVersion(version.timestamp);
        }
        return;
      }
      if (event.key === "Enter" && !inHistory) {
        const path = files[activeIndex];
        if (path) {
          event.preventDefault();
          onSelectPath(path);
        }
      }
    },
    [
      activeIndex,
      count,
      files,
      inHistory,
      onSelectPath,
      onSelectVersion,
      versions,
    ],
  );

  return (
    <div className="flex min-w-0 flex-col border-r border-[var(--sat-layout-border)]">
      <div className="shrink-0 p-2">
        <div className="relative">
          <Icon name="search"
            size={14}
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[var(--sat-text-muted)]"
          />
          <Input
            ref={inputRef}
            aria-label="File"
            className="h-8 pr-8 pl-8"
            value={inHistory ? label(selectedPath) : query}
            placeholder="Choose a file…"
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={handleKeyDown}
          />
          {(inHistory || query !== "") && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Clear"
              className="absolute top-1/2 right-1 -translate-y-1/2"
              onClick={() => {
                onQueryChange("");
                inputRef.current?.focus();
              }}
            >
              <Icon name="x" size={12} />
            </Button>
          )}
        </div>
      </div>

      <div
        ref={listRef}
        className="min-h-0 flex-1 overflow-y-auto basalt-slim-scroll"
      >
        {filesError && !inHistory ? (
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <span className="min-w-0 truncate sat-type-compact text-[var(--sat-state-danger)]">
              {filesError}
            </span>
            <Button variant="outline" size="sm" onClick={onRetryFiles}>
              Retry
            </Button>
          </div>
        ) : loading ? null : count === 0 ? (
          <p className="px-3 py-2 sat-type-compact text-[var(--sat-text-muted)]">
            {inHistory ? "No versions" : query ? "No files found" : ""}
          </p>
        ) : (
          <div
            style={{
              height: rowVirtualizer.getTotalSize(),
              position: "relative",
            }}
          >
            {rowVirtualizer.getVirtualItems().map((item) => {
              const index = item.index;
              return (
                <div
                  key={inHistory ? versions[index]?.timestamp : files[index]}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${item.start}px)`,
                  }}
                >
                  {inHistory ? (
                    <VersionRow
                      version={versions[index]!}
                      selected={
                        versions[index]?.timestamp === selectedTimestamp
                      }
                      onSelect={onSelectVersion}
                    />
                  ) : (
                    <FileRow
                      path={files[index]!}
                      selected={index === activeIndex}
                      onSelect={onSelectPath}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function FileRow({
  path,
  selected,
  onSelect,
}: {
  path: string;
  selected: boolean;
  onSelect: (path: string) => void;
}) {
  const badge = recoveryFileBadge(path);
  return (
    <Button
      variant="ghost"
      className={`h-8 w-full justify-between gap-2 px-2 text-left sat-type-body text-[var(--sat-text-primary)] ${
        selected
          ? "bg-[var(--sat-surface-3)]"
          : "hover:bg-[var(--sat-surface-2)]"
      }`}
      onClick={() => onSelect(path)}
    >
      <span className="min-w-0 truncate">{label(path)}</span>
      {badge && (
        <span className="shrink-0 rounded-[var(--sat-radius-sm)] bg-[var(--sat-surface-2)] px-1.5 py-0.5 sat-type-micro text-[var(--sat-text-muted)]">
          {badge}
        </span>
      )}
    </Button>
  );
}

function VersionRow({
  version,
  selected,
  onSelect,
}: {
  version: RecoveryVersion;
  selected: boolean;
  onSelect: (timestamp: string) => void;
}) {
  return (
    <Button
      variant="ghost"
      className={`flex h-12 w-full flex-col items-start justify-center px-2 text-left ${
        selected
          ? "bg-[var(--sat-accent-fill)] text-[var(--sat-text-on-accent)] hover:bg-[var(--sat-accent-fill)]"
          : "text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]"
      }`}
      onClick={() => onSelect(version.timestamp)}
    >
      <span className="truncate sat-type-compact">
        {formatAbsoluteTimestamp(Number(version.timestamp))}
      </span>
      <span
        className={
          selected
            ? "sat-type-micro opacity-80"
            : "sat-type-micro text-[var(--sat-text-muted)]"
        }
      >
        {formatSize(version.size_bytes)}
      </span>
    </Button>
  );
}
