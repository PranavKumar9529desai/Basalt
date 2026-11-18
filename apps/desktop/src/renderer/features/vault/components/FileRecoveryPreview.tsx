import { useMemo, type ReactNode } from "react";
import { IconHistory } from "@tabler/icons-react";
import { Button } from "@workspace/ui/components/ui/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { ScrollArea } from "@workspace/ui/components/ui/scroll-area";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import { formatRelativeTimestamp } from "@workspace/ui";
import type { RecoveryDiffState, RecoveryPreview } from "../types";

export interface FileRecoveryPreviewProps {
  preview: RecoveryPreview;
  showDiff: boolean;
  diff: RecoveryDiffState;
  hasSelection: boolean;
  vaultName?: string | null;
  /** Timestamp of the version the diff is compared against. */
  diffFrom: string | null;
  /** Timestamp of the version being previewed. */
  diffTo: string | null;
  onRetry: () => void;
}

const centered = (node: ReactNode) => (
  <div className="flex min-h-0 flex-1 items-center justify-center">{node}</div>
);

/**
 * The right pane of File recovery: the selected version's content, or the diff
 * against the next older version when "Show changes" is on. Static states
 * render centered instead of inside a ScrollArea, whose table-style viewport
 * would top-anchor them.
 */
export function FileRecoveryPreview({
  preview,
  showDiff,
  diff,
  hasSelection,
  vaultName,
  diffFrom,
  diffTo,
  onRetry,
}: FileRecoveryPreviewProps) {
  const diffLines = useMemo(
    () => (diff.status === "ready" ? diff.diff.lines : []),
    [diff],
  );

  if (showDiff) {
    if (diff.status === "loading") {
      return centered(
        <div className="flex items-center gap-2 text-[var(--sat-text-muted)]">
          <Spinner label="Loading changes" />
          <span className="sat-type-compact">Loading changes…</span>
        </div>,
      );
    }
    if (diff.status === "error") {
      return centered(
        <EmptyState
          title="Couldn't compare versions"
          description={diff.message}
        />,
      );
    }
    if (diff.status === "ready") {
      const changed = diff.diff.lines.some((line) => line.kind !== "equal");
      if (!changed && !diff.diff.truncated) {
        return centered(
          <EmptyState
            title="No changes from the previous version."
            description="This version is identical to the one before it."
          />,
        );
      }
      // Two versions captured in the same second would otherwise render the
      // same label twice; name the older one instead of repeating the time.
      const fromLabel = diffFrom
        ? formatRelativeTimestamp(Number(diffFrom), { includeSeconds: true })
        : "—";
      const toLabel = diffTo
        ? formatRelativeTimestamp(Number(diffTo), { includeSeconds: true })
        : "—";
      return (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-[var(--sat-layout-border)] px-3 py-1.5 sat-type-compact text-[var(--sat-text-muted)]">
            {fromLabel === toLabel
              ? `Changes from the previous version to ${toLabel}`
              : `Changes from ${fromLabel} to ${toLabel}`}
          </div>
          <ScrollArea className="min-h-0 flex-1">
            <div data-recovery-preview-body className="py-2 select-text">
              {diffLines.map((line, index) => (
                <div
                  key={`${index}-${line.kind}`}
                  className={
                    line.kind === "insert"
                      ? "flex gap-2 bg-[var(--sat-diff-insert-bg)] px-3 py-px font-mono sat-type-compact leading-relaxed"
                      : line.kind === "delete"
                        ? "flex gap-2 bg-[var(--sat-diff-delete-bg)] px-3 py-px font-mono sat-type-compact leading-relaxed"
                        : "flex gap-2 px-3 py-px font-mono sat-type-compact leading-relaxed"
                  }
                >
                  <span
                    aria-hidden
                    className="w-3 shrink-0 select-none text-[var(--sat-text-faint)]"
                  >
                    {line.kind === "insert"
                      ? "+"
                      : line.kind === "delete"
                        ? "-"
                        : " "}
                  </span>
                  <span className="whitespace-pre-wrap break-words text-[var(--sat-text-primary)]">
                    {line.segments
                      ? line.segments.map((segment, segmentIndex) => (
                          <span
                            key={segmentIndex}
                            className={
                              segment.kind === "insert"
                                ? "bg-[var(--sat-diff-insert-token)]"
                                : segment.kind === "delete"
                                  ? "bg-[var(--sat-diff-delete-token)]"
                                  : undefined
                            }
                          >
                            {segment.text}
                          </span>
                        ))
                      : line.text || "\u00a0"}
                  </span>
                </div>
              ))}
              {diff.diff.truncated && (
                <p className="px-3 py-2 sat-type-compact text-[var(--sat-text-muted)]">
                  Changes are too large to show in full.
                </p>
              )}
            </div>
          </ScrollArea>
        </div>
      );
    }
  }

  switch (preview.status) {
    case "ready":
      return (
        <ScrollArea className="min-h-0 flex-1">
          <pre
            data-recovery-preview-body
            className="whitespace-pre-wrap break-words p-4 font-mono sat-type-compact leading-relaxed text-[var(--sat-text-primary)] select-text"
          >
            {preview.content}
          </pre>
        </ScrollArea>
      );
    case "loading":
      return centered(
        <div className="flex items-center gap-2 text-[var(--sat-text-muted)]">
          <Spinner label="Loading version" />
          <span className="sat-type-compact">Loading version…</span>
        </div>,
      );
    case "empty":
      return centered(
        <EmptyState
          title="This version is empty"
          description="Nothing was saved in this version."
        />,
      );
    case "missing":
      return centered(
        <EmptyState
          title="This version is no longer available"
          description="It may have been cleaned up from recovery history."
          actions={
            <Button variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
          }
        />,
      );
    case "error":
      return centered(
        <EmptyState
          title="Couldn't load this version"
          description={preview.message}
          actions={
            <Button variant="outline" size="sm" onClick={onRetry}>
              Try again
            </Button>
          }
        />,
      );
    case "idle":
      return centered(
        hasSelection ? (
          <EmptyState
            title="No versions yet"
            description="Versions appear after you edit or delete this note."
          />
        ) : (
          <EmptyState
            icon={<IconHistory size={28} />}
            title="Select a note"
            description={
              vaultName
                ? `Recovery history for every note in “${vaultName}”. Versions appear after edits and are cleaned up automatically.`
                : "Recovery history for every note in this vault. Versions appear after edits and are cleaned up automatically."
            }
          />
        ),
      );
  }
}
