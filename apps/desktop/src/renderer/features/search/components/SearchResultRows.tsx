import { memo, useMemo, type CSSProperties } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { cn } from "@workspace/ui/lib/utils";

import type { FileMatch, Highlight, LineMatch } from "../types";

/** Window a snippet around its first highlight so the hit stays visible in narrow rows. */
function windowSnippet(
  text: string,
  highlights: Highlight[],
): { text: string; highlights: Highlight[] } {
  const valid = highlights
    .filter((h) => h.start < h.end && h.start < text.length && h.end > 0)
    .sort((a, b) => a.start - b.start);
  const first = valid[0];
  if (!first || first.start <= 36) {
    return { text, highlights: valid };
  }
  let start = Math.max(0, first.start - 24);
  if (start > 0) {
    const code = text.charCodeAt(start);
    if (code >= 0xdc00 && code <= 0xdfff) {
      start -= 1;
    }
  }
  const prefix = start > 0 ? "…" : "";
  const shift = prefix.length - start;
  return {
    text: `${prefix}${text.slice(start)}`,
    highlights: valid
      .map((h) => ({
        start: Math.max(prefix.length, h.start + shift),
        end: h.end + shift,
      }))
      .filter((h) => h.end > h.start),
  };
}

export function HighlightSpans({
  text,
  highlights,
  markClassName,
}: {
  text: string;
  highlights: Highlight[];
  markClassName: string;
}) {
  const windowed = useMemo(
    () => windowSnippet(text, highlights),
    [text, highlights],
  );
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (const h of windowed.highlights) {
    const start = Math.max(cursor, Math.min(h.start, windowed.text.length));
    const end = Math.max(start, Math.min(h.end, windowed.text.length));
    if (start > cursor) {
      parts.push(windowed.text.slice(cursor, start));
    }
    if (end > start) {
      parts.push(
        <span key={start} className={markClassName}>
          {windowed.text.slice(start, end)}
        </span>,
      );
    }
    cursor = end;
  }
  if (cursor < windowed.text.length) {
    parts.push(windowed.text.slice(cursor));
  }
  return <>{parts}</>;
}

/** Absolute position for a virtualized row inside the list's fixed container. */
export function rowStyle(top: number): CSSProperties {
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
  top,
  index,
  isFirst = false,
  measureRef,
}: {
  file: FileMatch;
  top: number;
  index: number;
  isFirst?: boolean;
  measureRef: (node: HTMLDivElement | null) => void;
}) {
  return (
    <div
      role="presentation"
      {...rowAriaProps(index)}
      ref={measureRef}
      style={rowStyle(top)}
      className={cn(
        "flex items-center gap-2 px-4 pb-1",
        isFirst ? "pt-2.5" : "pt-4",
      )}
    >
      <span className="min-w-0 flex-1 truncate sat-type-label font-semibold text-[var(--sat-text-primary)]">
        {file.title}
      </span>
      <span className="shrink-0 font-mono sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
        {file.matches.length}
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
  const isTitleHit = match.anchor?.kind === "title";
  const propertyOnly =
    !isTitleHit &&
    (match.anchor?.kind === "property" || match.lineNumber === 0);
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
      className="group w-full cursor-pointer px-2 text-left"
    >
      <div
        className={cn(
          "flex w-full items-center gap-3 rounded-md py-1.5 pl-4 pr-3 transition-colors duration-100",
          selected
            ? "bg-[color-mix(in_oklch,var(--sat-text-primary)_7%,transparent)]"
            : "group-hover:bg-[color-mix(in_oklch,var(--sat-text-primary)_4%,transparent)]",
        )}
      >
        <span
          className={cn(
            "flex w-8 shrink-0 items-center justify-end font-mono sat-type-micro tabular-nums text-[var(--sat-text-muted)] transition-opacity duration-100",
            selected ? "opacity-90" : "opacity-55",
          )}
        >
          {isTitleHit ? (
            <span className="rounded-[3px] bg-[var(--sat-surface-3)] px-1 text-[var(--sat-text-secondary)]">
              T
            </span>
          ) : propertyOnly ? (
            <Icon name="tag" className="size-3" />
          ) : (
            match.lineNumber
          )}
        </span>
        <span
          className={cn(
            "min-w-0 flex-1 truncate sat-type-compact leading-relaxed",
            selected
              ? "text-[var(--sat-text-secondary)]"
              : "text-[var(--sat-text-muted)]",
          )}
        >
          {propertyOnly ? (
            "Matched by tag or property"
          ) : match.highlights.length > 0 ? (
            <HighlightSpans
              text={match.text}
              highlights={match.highlights}
              markClassName={cn(
                "rounded-[3px] px-0.5 font-semibold text-[var(--sat-text-primary)]",
                selected
                  ? "bg-[var(--sat-find-match-active)]"
                  : "bg-[var(--sat-find-match)]",
              )}
            />
          ) : (
            <HighlightedText
              text={cleaned || match.text}
              query={query}
              markClassName={cn(
                "rounded-[3px] px-0.5 font-semibold text-[var(--sat-text-primary)]",
                selected
                  ? "bg-[var(--sat-find-match-active)]"
                  : "bg-[var(--sat-find-match)]",
              )}
            />
          )}
        </span>
      </div>
    </div>
  );
});
