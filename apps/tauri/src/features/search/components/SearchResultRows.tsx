import { memo, useMemo, type CSSProperties } from "react";
import { cn } from "@workspace/ui/lib/utils";

import type { FileMatch, LineMatch } from "../types";
import { getDocumentBadge, LeafIcon } from "./LeafIcon";

/** Absolute position for a virtualized row inside the grid's fixed container. */
function rowStyle(top: number): CSSProperties {
  return {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    transform: `translateY(${top}px)`,
  };
}

/** Clean raw markdown symbols so snippets read like natural prose without syntax noise. */
export function cleanMarkdownSnippet(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/, "")
    .replace(/^[\s*->•\d.]+\s+/, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target, alias) => alias || target)
    .trim();
}

/** Find the enclosing section heading for a match line. */
export function extractSectionHeading(match: LineMatch): string | null {
  if (/^#{1,6}\s+/.test(match.text)) {
    return match.text.replace(/^#{1,6}\s+/, "").trim();
  }
  if (match.contextBefore && match.contextBefore.length > 0) {
    for (let i = match.contextBefore.length - 1; i >= 0; i--) {
      const line = match.contextBefore[i];
      if (/^#{1,6}\s+/.test(line.text)) {
        return line.text.replace(/^#{1,6}\s+/, "").trim();
      }
    }
  }
  return null;
}

/**
 * File-group header row.
 */
export const FileRow = memo(function FileRow({
  file,
  top,
}: {
  file: FileMatch;
  top: number;
  query?: string;
}) {
  const badge = getDocumentBadge(file.path);
  return (
    <div
      style={rowStyle(top)}
      role="presentation"
      className="flex items-center gap-2 px-4 py-2 bg-[var(--sat-surface-2)] border-b border-[var(--sat-layout-border)]"
    >
      <LeafIcon
        path={file.path}
        leafKind={file.leafKind}
        className="size-3.5 shrink-0 text-[var(--sat-text-muted)]"
      />
      <span className="flex-1 truncate text-[11px] font-semibold text-[var(--sat-text-primary)]">
        {file.title}
      </span>
      {badge && (
        <span className="shrink-0 rounded bg-[var(--sat-surface-1)] px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[var(--sat-text-muted)]">
          {badge}
        </span>
      )}
      <span className="text-[10px] tabular-nums text-[var(--sat-text-muted)]">
        {file.matches.length}
      </span>
    </div>
  );
});

/**
 * One deduplicated file search card with a callout stripe on active selection,
 * clean unhighlighted typography, and a subtle +N match counter badge when
 * multiple matches exist within the document.
 */
export const MatchRow = memo(function MatchRow({
  file,
  match,
  extraMatchCount = 0,
  selected,
  top,
  onOpen,
  optionId,
}: {
  file: FileMatch;
  match?: LineMatch;
  extraMatchCount?: number;
  selected: boolean;
  top: number;
  onOpen: (path: string, line: number) => void;
  optionId: string;
  query?: string;
}) {
  const heading = useMemo(
    () => (match ? match.heading ?? extractSectionHeading(match) : null),
    [match],
  );
  const cleaned = useMemo(
    () => (match ? cleanMarkdownSnippet(match.text) : ""),
    [match],
  );
  return (
    <div
      id={optionId}
      // Virtualized rows cannot use native <option> elements.
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      style={rowStyle(top)}
      onClick={() => onOpen(file.path, match?.lineNumber ?? 1)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(file.path, match?.lineNumber ?? 1);
        }
      }}
      className={cn(
        "w-full cursor-pointer flex flex-col gap-1 px-5 py-3 text-left transition-colors duration-100 border-l-[3px]",
        selected
          ? "bg-[var(--sat-surface-2)] border-l-[var(--sat-accent-primary)]"
          : "border-l-transparent hover:bg-[var(--sat-surface-2)]",
      )}
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-[13px] font-semibold text-[var(--sat-text-primary)]">
          {file.title}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          {heading && (
            <span
              className={cn(
                "text-[11px] font-medium truncate max-w-[180px]",
                selected
                  ? "text-[var(--sat-accent-primary)]"
                  : "text-[var(--sat-text-muted)]",
              )}
            >
              § {heading}
            </span>
          )}
          {extraMatchCount > 0 && (
            <span className="rounded bg-[var(--sat-surface-3)] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-[var(--sat-text-muted)]">
              +{extraMatchCount}
            </span>
          )}
        </div>
      </div>
      <p
        className={cn(
          "text-[12px] leading-relaxed line-clamp-2 text-left",
          selected
            ? "text-[var(--sat-text-secondary)]"
            : "text-[var(--sat-text-muted)]",
        )}
      >
        {cleaned || match?.text || file.path}
      </p>
    </div>
  );
});
