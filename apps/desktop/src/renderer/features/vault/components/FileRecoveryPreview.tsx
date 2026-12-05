import { useMemo } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { ScrollArea } from "@workspace/ui/components/ui/scroll-area";
import { formatAbsoluteTimestamp } from "@workspace/ui";
import type {
  RecoveryDiffState,
  RecoveryPreview,
} from "../types";

export interface FileRecoveryPreviewProps {
  preview: RecoveryPreview;
  showDiff: boolean;
  diff: RecoveryDiffState;
  /** Timestamp of the version the diff is compared against. */
  diffFrom: string | null;
  /** Timestamp of the version being previewed. */
  diffTo: string | null;
  onRetry: () => void;
}

/**
 * The reader: the selected version's content, or its diff against the next
 * older version when "Show changes" is on.
 */
export function FileRecoveryPreview({
  preview,
  showDiff,
  diff,
  diffFrom,
  diffTo,
  onRetry,
}: FileRecoveryPreviewProps) {
  const diffLines = useMemo(
    () => (diff.status === "ready" ? diff.diff.lines : []),
    [diff],
  );

  if (showDiff) {
    if (diff.status === "ready") {
      if (diff.diff.truncated && diffLines.length === 0) {
        return (
          <div className="flex min-h-0 flex-1 items-center justify-center px-4 text-center">
            <span
              data-recovery-preview-body
              className="sat-type-compact text-[var(--sat-text-muted)]"
            >
              Snapshot exceeds the 256 KB diff limit. Turn off Show changes to
              preview or restore.
            </span>
          </div>
        );
      }
      if (
        !diff.diff.truncated &&
        diffLines.every((line) => line.kind === "equal")
      ) {
        return null;
      }
      const fromLabel = diffFrom
        ? formatAbsoluteTimestamp(Number(diffFrom))
        : "";
      const toLabel = diffTo ? formatAbsoluteTimestamp(Number(diffTo)) : "";
      const headerLabel =
        fromLabel && fromLabel !== toLabel
          ? `${fromLabel} → ${toLabel}`
          : toLabel;
      return (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-[var(--sat-layout-border)] px-3 py-1.5 sat-type-compact text-[var(--sat-text-muted)]">
            {headerLabel}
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
                <div className="px-3 pt-2 sat-type-micro text-[var(--sat-text-muted)]">
                  Diff truncated at 4,000 lines.
                </div>
              )}
            </div>
          </ScrollArea>
        </div>
      );
    }
    if (diff.status === "error") {
      return (
        <div className="flex min-h-0 flex-1 items-center justify-center gap-2">
          <span className="sat-type-compact text-[var(--sat-state-danger)]">
            {diff.message}
          </span>
        </div>
      );
    }
    return null;
  }

  if (preview.status === "ready") {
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
  }

  if (preview.status === "missing" || preview.status === "error") {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center gap-2">
        <span className="sat-type-compact text-[var(--sat-state-danger)]">
          {preview.status === "error" ? preview.message : "Version unavailable"}
        </span>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }

  return null;
}
