import { Icon } from "@workspace/ui/components/icons";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useMemo, useRef, useState, type FC } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import { Input } from "@workspace/ui/components/ui/input";
import type { BacklinkEntry, BacklinkMention } from "../types";
import {
  buildBacklinksRows,
  unlinkedMentionCount,
  type BacklinksRow,
  type BacklinksSectionRow,
} from "../lib/backlinkRows";
import {
  BacklinkHintRow,
  BacklinkMentionRow,
  BacklinkNoteRow,
  BacklinkSectionRow,
  BacklinkUnlinkedRow,
} from "./BacklinksRow";

const ROW_HEIGHT = 26;

interface BacklinksViewProps {
  /** Notes that link to the active note, each with its mention lines. */
  backlinks: BacklinkEntry[];
  loading?: boolean;
  loadError?: boolean;
  unlinkedMentions: BacklinkEntry[];
  unlinkedExpanded?: boolean;
  onToggleUnlinked?: () => void;
  onOpenNote: (path: string, line?: number) => void;
  onLinkMention: (path: string, mention: BacklinkMention) => Promise<boolean>;
}

/**
 * Right-dock backlinks panel: linked notes with their mention lines, then
 * unlinked mentions with a link action. One virtualized scroll owns both
 * sections; each section folds from its header.
 */
export const BacklinksView: FC<BacklinksViewProps> = ({
  backlinks,
  loading = false,
  loadError = false,
  unlinkedMentions,
  unlinkedExpanded = true,
  onToggleUnlinked,
  onOpenNote,
  onLinkMention,
}) => {
  const parentRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState("");
  const [linkedCollapsed, setLinkedCollapsed] = useState(false);
  const [fallbackUnlinkedExpanded, setFallbackUnlinkedExpanded] = useState(
    unlinkedExpanded,
  );
  const [linkingKeys, setLinkingKeys] = useState<Set<string>>(new Set());
  const [linkError, setLinkError] = useState<string | null>(null);

  const unlinkedOpen = onToggleUnlinked
    ? unlinkedExpanded
    : fallbackUnlinkedExpanded;
  const toggleUnlinked = () => {
    if (onToggleUnlinked) onToggleUnlinked();
    else setFallbackUnlinkedExpanded((open) => !open);
  };

  const rows = useMemo(
    () =>
      buildBacklinksRows({
        backlinks,
        unlinkedMentions,
        filter,
        linkedCollapsed,
        unlinkedCollapsed: !unlinkedOpen,
      }),
    [backlinks, unlinkedMentions, filter, linkedCollapsed, unlinkedOpen],
  );

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
    paddingStart: 4,
    paddingEnd: 32,
  });

  const hasAnyMentions =
    backlinks.length > 0 || unlinkedMentions.length > 0;
  const unlinkedTotal = unlinkedMentionCount(unlinkedMentions);
  const filtering = filter.trim().length > 0;
  const linkedSection = rows.find(
    (row): row is BacklinksSectionRow =>
      row.kind === "section" && row.id === "linked",
  );
  const unlinkedSection = rows.find(
    (row): row is BacklinksSectionRow =>
      row.kind === "section" && row.id === "unlinked",
  );
  // The header mirrors what the sections show; while filtering, section counts
  // are the filtered counts, so the header uses those instead of dataset totals.
  const linkedCount = filtering
    ? (linkedSection?.count ?? 0)
    : backlinks.length;
  const unlinkedCount = filtering
    ? (unlinkedSection?.count ?? null)
    : unlinkedOpen || unlinkedTotal > 0
      ? unlinkedTotal
      : null;

  async function handleLinkMention(
    entry: BacklinkEntry,
    mention: BacklinkMention,
  ): Promise<void> {
    const key = `${entry.path}:${mention.line}`;
    setLinkError(null);
    setLinkingKeys((keys) => new Set(keys).add(key));
    try {
      if (!(await onLinkMention(entry.path, mention))) {
        setLinkError("Mention changed or editor unavailable. Reopen and retry.");
      }
    } catch (error) {
      setLinkError(String(error));
    } finally {
      setLinkingKeys((keys) => {
        const next = new Set(keys);
        next.delete(key);
        return next;
      });
    }
  }

  const renderRow = (row: BacklinksRow) => {
    switch (row.kind) {
      case "section":
        return (
          <BacklinkSectionRow
            row={row}
            onToggle={() => {
              if (row.id === "linked") setLinkedCollapsed((collapsed) => !collapsed);
              else toggleUnlinked();
            }}
          />
        );
      case "note":
        return (
          <BacklinkNoteRow
            row={row}
            onOpen={() => onOpenNote(row.entry.path)}
          />
        );
      case "mention":
        return (
          <BacklinkMentionRow
            row={row}
            onOpen={() => onOpenNote(row.entry.path, row.mention.line)}
          />
        );
      case "hint":
        return <BacklinkHintRow />;
      case "empty":
        return (
          <p className="flex h-full items-center pl-5 sat-type-label text-[var(--sat-text-muted)]">
            {row.message}
          </p>
        );
      case "unlinked": {
        const key = `${row.entry.path}:${row.mention.line}`;
        return (
          <BacklinkUnlinkedRow
            row={row}
            linking={linkingKeys.has(key)}
            onOpen={() => onOpenNote(row.entry.path, row.mention.line)}
            onLink={() => void handleLinkMention(row.entry, row.mention)}
          />
        );
      }
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--sat-surface-2)]">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-[var(--sat-layout-border)] px-2">
        <span className="sat-type-label font-medium uppercase tracking-wider text-[var(--sat-text-muted)]">
          Backlinks
        </span>
        {hasAnyMentions && (
          <span className="ml-auto sat-type-label tabular-nums text-[var(--sat-text-muted)]">
            {linkedCount} linked
            {unlinkedCount !== null && (
              <>
                <span className="px-1 text-[var(--sat-text-faint)]">·</span>
                {unlinkedCount} unlinked
              </>
            )}
          </span>
        )}
      </div>

      {hasAnyMentions && (
        <div className="shrink-0 px-2 py-1.5">
          <div className="relative flex items-center">
            <Icon name="search"
              size={12}
              className="pointer-events-none absolute left-2 text-[var(--sat-text-muted)]"
            />
            <Input
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="Filter mentions…"
              aria-label="Filter backlinks"
              className="h-7 w-full rounded-[var(--sat-radius-sm)] border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] py-0 pl-6 pr-2 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus:border-[var(--sat-accent-primary)] focus:outline-hidden"
            />
          </div>
        </div>
      )}

      {linkError && (
        <p
          role="alert"
          className="shrink-0 px-3 pb-1 sat-type-label text-[var(--sat-state-danger)]"
        >
          {linkError}
        </p>
      )}

      {loading ? (
        <p className="px-4 py-3 sat-type-compact text-[var(--sat-text-muted)]">
          Loading backlinks…
        </p>
      ) : loadError ? (
        <p
          role="alert"
          className="px-4 py-3 sat-type-compact text-[var(--sat-state-danger)]"
        >
          Could not load backlinks.
        </p>
      ) : rows.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 pb-8 text-center">
          <p className="sat-type-compact text-[var(--sat-text-muted)]">
            No matches for “{filter}”.
          </p>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setFilter("")}
          >
            Clear filter
          </Button>
        </div>
      ) : (
        <div
          ref={parentRef}
          className="min-h-0 flex-1 overflow-auto px-1 pb-2"
          data-testid="backlinks-list"
        >
          <div
            className="relative w-full"
            style={{ height: rowVirtualizer.getTotalSize() }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualRow) => {
              const row = rows[virtualRow.index];
              return (
                <div
                  key={
                    row.kind === "section"
                      ? `section:${row.id}`
                      : row.kind === "note"
                        ? `note:${row.entry.path}`
                        : row.kind === "hint"
                          ? `hint:${row.entry.path}`
                          : row.kind === "empty"
                            ? "empty:linked"
                            : `${row.kind}:${row.entry.path}:${row.mention.line}`
                  }
                  className="absolute w-full"
                  style={{
                    top: 0,
                    left: 0,
                    transform: `translateY(${virtualRow.start}px)`,
                    height: ROW_HEIGHT,
                  }}
                >
                  {renderRow(row)}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
