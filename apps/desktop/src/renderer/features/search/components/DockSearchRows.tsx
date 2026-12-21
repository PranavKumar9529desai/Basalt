import { memo } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { Button } from "@workspace/ui/components/ui/button";
import { getDocumentBadge } from "../lib/documentBadge";
import type { FileMatch, Highlight, LineMatch } from "../types";
import { LeafIcon } from "./LeafIcon";
import {
  cleanMarkdownSnippet,
  HighlightSpans,
  rowStyle,
} from "./SearchResultRows";

const MATCH_MARK_CLASS =
  "rounded-[2px] bg-[var(--sat-find-match)] px-0.5 font-medium text-[var(--sat-text-primary)]";

function exactTitleHighlights(title: string, query: string): Highlight[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const hay = title.toLowerCase();
  const ranges: Highlight[] = [];
  let from = 0;
  while (from < hay.length) {
    const idx = hay.indexOf(needle, from);
    if (idx === -1) break;
    ranges.push({ start: idx, end: idx + needle.length });
    from = idx + needle.length;
  }
  return ranges;
}

interface RowPosition {
  top: number;
  index: number;
  measureRef: (node: HTMLDivElement | null) => void;
}

/**
 * File-group header: the collapse control and the file's identity, stated
 * once per group. Virtualized, so each row positions itself with `rowStyle`.
 */
export const DockFileHeaderRow = memo(function DockFileHeaderRow({
  file,
  collapsed,
  top,
  index,
  measureRef,
  query,
  onToggle,
  onOpen,
}: RowPosition & {
  file: FileMatch;
  collapsed: boolean;
  query: string;
  onToggle: (path: string) => void;
  onOpen: (path: string, line?: number) => void;
}) {
  const badge = getDocumentBadge(file.path);
  const titleHighlights = exactTitleHighlights(file.title, query);
  return (
    <div
      data-index={index}
      ref={measureRef}
      style={rowStyle(top)}
      className="group pt-1"
    >
      <div className="flex h-[26px] items-center gap-0.5 rounded-[var(--sat-radius-sm)] px-1 sat-type-compact select-none hover:bg-[var(--sat-surface-2)]">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={(event) => {
            event.stopPropagation();
            onToggle(file.path);
          }}
          className="h-5 w-5 shrink-0 p-0 text-[var(--sat-text-muted)] hover:bg-transparent hover:text-[var(--sat-text-primary)]"
          aria-label={collapsed ? "Expand file matches" : "Collapse file matches"}
        >
          {collapsed ? (
            <Icon name="chevron-right" size={12} />
          ) : (
            <Icon name="chevron-down" size={12} />
          )}
        </Button>

        <Button
          type="button"
          variant="ghost"
          onClick={() => onOpen(file.path)}
          className="flex h-full min-w-0 flex-1 items-center justify-start gap-1.5 px-0.5 text-left font-normal hover:bg-transparent"
        >
          <LeafIcon
            path={file.path}
            leafKind={file.leafKind}
            className="size-3.5 shrink-0 text-[var(--sat-text-muted)]"
          />
          <span className="flex-1 truncate font-medium text-[var(--sat-text-primary)] sat-type-compact">
            {titleHighlights.length > 0 ? (
              <HighlightSpans
                text={file.title}
                highlights={titleHighlights}
                markClassName={MATCH_MARK_CLASS}
              />
            ) : (
              file.title
            )}
          </span>
          {badge && (
            <span className="shrink-0 sat-type-micro uppercase tracking-wide text-[var(--sat-text-muted)] opacity-70">
              {badge}
            </span>
          )}
          <span className="shrink-0 pr-1 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
            {file.matches.length}
          </span>
        </Button>
      </div>
    </div>
  );
});

/**
 * One search hit: clean windowed prose snippet with exact match highlights
 * and a quiet line number on the right.
 */
export const DockMatchRow = memo(function DockMatchRow({
  file,
  match,
  propertyOnly,
  query,
  showMoreContext,
  top,
  index,
  measureRef,
  onOpen,
}: RowPosition & {
  file: FileMatch;
  match: LineMatch;
  propertyOnly: boolean;
  query: string;
  showMoreContext: boolean;
  onOpen: (path: string, line?: number) => void;
}) {
  const cleaned = propertyOnly ? "" : cleanMarkdownSnippet(match.text);
  const hasContext =
    !propertyOnly &&
    showMoreContext &&
    (match.contextBefore.length > 0 || match.contextAfter.length > 0);

  return (
    <div
      data-index={index}
      ref={measureRef}
      style={rowStyle(top)}
      className="pl-3.5 pr-0.5"
    >
      <div className="border-l border-[var(--sat-layout-border)] pl-1.5">
        <Button
          type="button"
          variant="ghost"
          onClick={() => onOpen(file.path, propertyOnly ? 0 : match.lineNumber)}
          className="group/match flex h-auto min-h-[26px] w-full flex-col items-stretch justify-center rounded-[var(--sat-radius-sm)] px-1.5 py-0.5 text-left font-normal text-[var(--sat-text-muted)] transition-colors sat-type-compact hover:bg-[var(--sat-surface-2)] hover:text-[var(--sat-text-secondary)]"
        >
          {hasContext && match.contextBefore.length > 0 && (
            <div className="w-full truncate sat-type-label text-[var(--sat-text-muted)] opacity-55">
              {match.contextBefore.map((context) => (
                <div key={context.lineNumber} className="truncate">
                  {cleanMarkdownSnippet(context.text) || context.text}
                </div>
              ))}
            </div>
          )}

          <div className="flex w-full min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate">
              {propertyOnly ? (
                "Matched by tag or property"
              ) : match.highlights.length > 0 ? (
                <HighlightSpans
                  text={match.text}
                  highlights={match.highlights}
                  markClassName={MATCH_MARK_CLASS}
                />
              ) : (
                <HighlightedText
                  text={cleaned || match.text}
                  query={query}
                  markClassName={MATCH_MARK_CLASS}
                />
              )}
            </span>

            {propertyOnly ? (
              <Icon
                name="tag"
                size={11}
                className="shrink-0 text-[var(--sat-text-muted)] opacity-50"
              />
            ) : match.lineNumber > 0 ? (
              <span className="shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-muted)] opacity-45 group-hover/match:opacity-80">
                {match.lineNumber}
              </span>
            ) : null}
          </div>

          {hasContext && match.contextAfter.length > 0 && (
            <div className="w-full truncate sat-type-label text-[var(--sat-text-muted)] opacity-55">
              {match.contextAfter.map((context) => (
                <div key={context.lineNumber} className="truncate">
                  {cleanMarkdownSnippet(context.text) || context.text}
                </div>
              ))}
            </div>
          )}
        </Button>
      </div>
    </div>
  );
});
