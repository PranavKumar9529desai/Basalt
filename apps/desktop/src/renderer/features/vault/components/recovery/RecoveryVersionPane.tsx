import { useEffect, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Button } from "@workspace/ui/components/ui/button";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import { formatRelativeTimestamp, formatSize } from "@workspace/ui";
import type { RecoveryListStatus, RecoveryVersion } from "../../types";

const ROW_HEIGHT = 48;

interface RecoveryVersionPaneProps {
  versions: RecoveryVersion[];
  status: RecoveryListStatus;
  error: string | null;
  selectedTimestamp: string | null;
  onSelect: (timestamp: string) => void;
  onRetry: () => void;
}

/** One note's versions, newest first, virtualized. */
export function RecoveryVersionPane({
  versions,
  status,
  error,
  selectedTimestamp,
  onSelect,
  onRetry,
}: RecoveryVersionPaneProps) {
  const listRef = useRef<HTMLDivElement>(null);

  const rowVirtualizer = useVirtualizer({
    count: versions.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 4,
    initialRect: { width: 190, height: 420 },
  });

  const selectedIndex = versions.findIndex(
    (version) => version.timestamp === selectedTimestamp,
  );
  useEffect(() => {
    if (selectedIndex >= 0) {
      rowVirtualizer.scrollToIndex(selectedIndex, { align: "auto" });
    }
  }, [selectedIndex, rowVirtualizer]);

  return (
    <div
      aria-label="Versions"
      data-recovery-pane="versions"
      data-status={status}
      className="flex w-[190px] shrink-0 flex-col border-r border-[var(--sat-layout-border)]"
    >
      <div className="flex shrink-0 items-center justify-between px-3 pt-2 pb-1">
        <span className="sat-type-label font-medium text-[var(--sat-text-muted)]">
          Versions
        </span>
        {status === "ready" && (
          <span className="sat-type-micro tabular-nums text-[var(--sat-text-faint)]">
            {versions.length}
          </span>
        )}
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto p-1 basalt-slim-scroll">
        {status === "loading" && (
          <div className="flex items-center gap-2 p-2 text-[var(--sat-text-muted)]">
            <Spinner size="sm" label="Loading versions" />
            <span className="sat-type-compact">Loading versions…</span>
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
        {status === "idle" && (
          <p className="p-2 sat-type-compact text-[var(--sat-text-muted)]">
            Pick a note to see its versions.
          </p>
        )}
        {status === "ready" && versions.length === 0 && (
          <p className="p-2 sat-type-compact text-[var(--sat-text-muted)]">
            No versions for this note.
          </p>
        )}
        {status === "ready" && versions.length > 0 && (
          <div
            style={{ height: rowVirtualizer.getTotalSize(), position: "relative" }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const version = versions[virtualRow.index];
              const changeSummary =
                version.stats_valid &&
                (version.added_lines > 0 || version.removed_lines > 0)
                  ? ` · +${version.added_lines} −${version.removed_lines}`
                  : "";
              const isSelected = version.timestamp === selectedTimestamp;
              return (
                <div
                  key={version.timestamp}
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
                    variant="ghost"
                    data-version-row
                    aria-current={isSelected ? "true" : undefined}
                    onClick={() => onSelect(version.timestamp)}
                    className={`h-full w-full flex-col items-start justify-center gap-0.5 rounded-[var(--sat-radius-sm)] px-2 py-1.5 text-left ${
                      isSelected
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
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
