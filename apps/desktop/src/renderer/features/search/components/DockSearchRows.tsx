import { memo } from "react";
import { Icon } from "@workspace/ui/components/icons";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { Button } from "@workspace/ui/components/ui/button";
import { getDocumentBadge } from "../lib/documentBadge";
import type { FileMatch, LineMatch } from "../types";
import { LeafIcon } from "./LeafIcon";
import { rowStyle } from "./SearchResultRows";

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
  return (
    <div
      data-index={index}
      ref={measureRef}
      style={rowStyle(top)}
      className="group mb-1 rounded"
    >
      <div className="flex items-center gap-0.5 rounded px-1 py-0.5 sat-type-compact select-none hover:bg-[var(--sat-surface-1)]">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={(event) => {
            event.stopPropagation();
            onToggle(file.path);
          }}
          className="h-5 w-5 p-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
          aria-label={collapsed ? "Expand file matches" : "Collapse file matches"}
        >
          {collapsed ? (
            <Icon name="chevron-right" size={13} />
          ) : (
            <Icon name="chevron-down" size={13} />
          )}
        </Button>

        <Button
          type="button"
          variant="ghost"
          onClick={() => onOpen(file.path)}
          className="flex h-auto min-w-0 flex-1 items-center justify-start gap-1.5 px-1 py-1 text-left font-normal hover:bg-transparent"
        >
          <LeafIcon
            path={file.path}
            leafKind={file.leafKind}
            className="size-3.5 shrink-0 text-[var(--sat-text-muted)]"
          />
          <span className="flex-1 truncate font-medium text-[var(--sat-text-primary)] sat-type-compact">
            <HighlightedText text={file.title} query={query} />
          </span>
          {badge && (
            <span className="shrink-0 rounded bg-[var(--sat-surface-2)] px-1 py-0.2 sat-type-micro font-semibold uppercase tracking-wide text-[var(--sat-text-muted)]">
              {badge}
            </span>
          )}
          <span className="shrink-0 rounded bg-[var(--sat-surface-2)] px-1.5 py-0.2 sat-type-micro tabular-nums text-[var(--sat-text-muted)]">
            {file.matches.length}
          </span>
        </Button>
      </div>
    </div>
  );
});

/**
 * One search hit: line number plus prose snippet. The file identity lives in
 * the group header once, not on every hit.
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
  return (
    <div
      data-index={index}
      ref={measureRef}
      style={rowStyle(top)}
      className="ml-4 mt-0.5 border-l border-[var(--sat-layout-border)] pl-1.5"
    >
      {propertyOnly ? (
        <Button
          type="button"
          variant="ghost"
          onClick={() => onOpen(file.path, 0)}
          className="group/match block h-auto w-full justify-start rounded px-2 py-1 text-left font-normal leading-snug text-[var(--sat-text-muted)] transition-colors sat-type-label hover:bg-[var(--sat-surface-1)] hover:text-[var(--sat-text-primary)]"
        >
          <div className="flex items-center gap-1 sat-type-micro tabular-nums text-[var(--sat-text-muted)] opacity-70">
            <span>•</span>
          </div>
          <div className="truncate text-[var(--sat-text-primary)] sat-type-label">
            Matched by tag or property
          </div>
        </Button>
      ) : (
        <Button
          type="button"
          variant="ghost"
          onClick={() => onOpen(file.path, match.lineNumber)}
          className="group/match block h-auto w-full justify-start rounded px-2 py-1 text-left font-normal leading-snug text-[var(--sat-text-muted)] transition-colors sat-type-label hover:bg-[var(--sat-surface-1)] hover:text-[var(--sat-text-primary)]"
        >
          <div className="flex items-center gap-1 sat-type-micro tabular-nums text-[var(--sat-text-muted)] opacity-70">
            <span>Ln {match.lineNumber}</span>
          </div>

          {showMoreContext && match.contextBefore.length > 0 && (
            <div className="truncate font-mono sat-type-micro opacity-60">
              {match.contextBefore.map((context) => (
                <div key={context.lineNumber} className="truncate">
                  {context.text}
                </div>
              ))}
            </div>
          )}

          <div className="truncate font-mono text-[var(--sat-text-primary)] sat-type-label">
            <HighlightedText text={match.text} query={query} />
          </div>

          {showMoreContext && match.contextAfter.length > 0 && (
            <div className="truncate font-mono sat-type-micro opacity-60">
              {match.contextAfter.map((context) => (
                <div key={context.lineNumber} className="truncate">
                  {context.text}
                </div>
              ))}
            </div>
          )}
        </Button>
      )}
    </div>
  );
});
