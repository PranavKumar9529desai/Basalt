import { memo, useMemo, type CSSProperties } from "react";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { cn } from "@workspace/ui/lib/utils";

import type { FileMatch, LineMatch } from "../types";
import { LeafIcon } from "./LeafIcon";

/** Absolute position for a virtualized row inside the list's fixed container. */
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
function cleanMarkdownSnippet(raw: string): string {
  return raw
    .replace(/^#{1,6}\s+/, "")
    .replace(/^\s*[-*+]\s+/, "")
    .replace(/^\s*\d+[.)]\s+/, "")
    .replace(/^\s*\[[ xX]\]\s+/, "")
    .replace(/==([^=]+)==/g, "$1")
    .replace(/\s+\^[A-Za-z0-9-]{4,}\s*$/, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target, alias) => alias || target)
    .trim();
}

function rowAriaProps(index: number) {
  return { "data-index": index } as const;
}

/**
 * File-group header row — the file's identity appears once per group, so the
 * match rows below never repeat the title, the view type or a section badge.
 */
export const FileRow = memo(function FileRow({
  file,
  matches,
  top,
  index,
  measureRef,
}: {
  file: FileMatch;
  /** Rendered match rows for this file (deduplicated). */
  matches: number;
  top: number;
  index: number;
  measureRef: (node: HTMLDivElement | null) => void;
}) {
  return (
    <div
      role="presentation"
      {...rowAriaProps(index)}
      ref={measureRef}
      style={rowStyle(top)}
      className="flex items-center gap-2 px-4 pb-1 pt-2.5"
    >
      <LeafIcon
        path={file.path}
        leafKind={file.leafKind}
        className="size-3.5 shrink-0 text-[var(--sat-text-muted)]"
      />
      <span className="min-w-0 flex-1 truncate sat-type-label font-semibold text-[var(--sat-text-primary)]">
        {file.title}
      </span>
      <span className="shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
        {matches}
      </span>
    </div>
  );
});

/**
 * One search hit: line number + prose snippet, with the query emphasized.
 * The file name lives in the group header, not here.
 */
export const MatchRow = memo(function MatchRow({
  file,
  match,
  selected,
  top,
  index,
  measureRef,
  onOpen,
  optionId,
  query,
}: {
  file: FileMatch;
  match: LineMatch;
  selected: boolean;
  top: number;
  index: number;
  measureRef: (node: HTMLDivElement | null) => void;
  onOpen: (path: string, line: number) => void;
  optionId: string;
  query?: string;
}) {
  const cleaned = useMemo(() => cleanMarkdownSnippet(match.text), [match.text]);
  const propertyOnly = match.lineNumber === 0;
  return (
    <div
      id={optionId}
      // Virtualized rows cannot be native <option> elements, and the input owns
      // focus — the option role lets the listbox expose the active row.
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized rows cannot be native <option>; focus stays in the input
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      {...rowAriaProps(index)}
      ref={measureRef}
      style={rowStyle(top)}
      onClick={() => onOpen(file.path, match.lineNumber)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(file.path, match.lineNumber);
        }
      }}
      className={cn(
        "flex w-full cursor-pointer items-center gap-3 border-l-[3px] py-2 pl-4 pr-5 text-left transition-colors duration-100",
        selected
          ? "border-l-[var(--sat-accent-primary)] bg-[var(--sat-surface-2)]"
          : "border-l-transparent hover:bg-[var(--sat-surface-2)]",
      )}
    >
      <span className="w-7 shrink-0 text-right sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
        {propertyOnly ? "•" : match.lineNumber}
      </span>
      <span
        className={cn(
          "min-w-0 flex-1 truncate sat-type-compact leading-relaxed",
          selected
            ? "text-[var(--sat-text-secondary)]"
            : "text-[var(--sat-text-muted)]",
        )}
      >
        <HighlightedText
          text={propertyOnly ? "Matched by tag or property" : cleaned || match.text}
          query={query}
        />
      </span>
    </div>
  );
});
