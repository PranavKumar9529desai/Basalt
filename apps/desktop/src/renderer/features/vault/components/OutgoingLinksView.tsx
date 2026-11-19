import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useMemo, useRef, useState, type FC } from "react";
import type { OutgoingLinkEntry, OutgoingUnlinkedMatch } from "../types";
import {
  buildOutgoingRows,
  type OutgoingRow,
  type OutgoingSectionRow,
} from "../lib/outgoingRows";
import {
  OutgoingLinkRowView,
  OutgoingMatchRowView,
  OutgoingSectionHeaderRow,
} from "./OutgoingLinksRow";

const ROW_HEIGHT = 30;

interface OutgoingLinksViewProps {
  /** Unique outgoing links of the active note, in first-occurrence order. */
  links: OutgoingLinkEntry[];
  loading?: boolean;
  loadError?: boolean;
  unlinkedMentions: OutgoingUnlinkedMatch[];
  unlinkedExpanded?: boolean;
  onToggleUnlinked?: () => void;
  onOpenLink: (entry: OutgoingLinkEntry) => void;
  onOpenMatch: (match: OutgoingUnlinkedMatch) => void;
  onLinkMatch: (match: OutgoingUnlinkedMatch, file: string) => Promise<boolean>;
  /** The note currently shown; a change clears a stale link error. */
  targetPath?: string | null;
}

/**
 * Right-dock outgoing-links panel: the note's links as a flat list (one row
 * per unique target+anchor, like Obsidian), then unlinked mentions with a
 * link button per same-named destination. Both sections fold from their
 * header; the unlinked list loads only while expanded.
 */
export const OutgoingLinksView: FC<OutgoingLinksViewProps> = ({
  links,
  loading = false,
  loadError = false,
  unlinkedMentions,
  unlinkedExpanded = false,
  onToggleUnlinked,
  onOpenLink,
  onOpenMatch,
  onLinkMatch,
  targetPath = null,
}) => {
  const parentRef = useRef<HTMLDivElement>(null);
  const [linksCollapsed, setLinksCollapsed] = useState(false);
  const [fallbackUnlinkedExpanded, setFallbackUnlinkedExpanded] =
    useState(unlinkedExpanded);
  const [linkingKeys, setLinkingKeys] = useState<Set<string>>(new Set());
  const [linkError, setLinkError] = useState<string | null>(null);

  useEffect(() => {
    setLinkError(null);
  }, [targetPath]);

  const unlinkedOpen = onToggleUnlinked
    ? unlinkedExpanded
    : fallbackUnlinkedExpanded;
  const toggleUnlinked = () => {
    if (onToggleUnlinked) onToggleUnlinked();
    else setFallbackUnlinkedExpanded((open) => !open);
  };

  const rows = useMemo(
    () =>
      buildOutgoingRows({
        links,
        unlinked: unlinkedMentions,
        linksCollapsed,
        unlinkedCollapsed: !unlinkedOpen,
      }),
    [links, unlinkedMentions, linksCollapsed, unlinkedOpen],
  );

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
    paddingStart: 4,
    paddingEnd: 32,
  });

  const linksSection = rows.find(
    (row): row is OutgoingSectionRow =>
      row.kind === "section" && row.id === "links",
  );
  const unlinkedSection = rows.find(
    (row): row is OutgoingSectionRow =>
      row.kind === "section" && row.id === "unlinked",
  );
  const linksCount = linksSection?.count ?? null;
  const unlinkedCount = unlinkedSection?.count ?? null;
  const summary = [
    linksCount !== null
      ? `${linksCount} ${linksCount === 1 ? "link" : "links"}`
      : null,
    unlinkedCount !== null ? `${unlinkedCount} unlinked` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  async function handleLinkMatch(
    match: OutgoingUnlinkedMatch,
    file: string,
  ): Promise<void> {
    const key = `${file}:${match.line}:${match.startColumn}`;
    setLinkError(null);
    setLinkingKeys((keys) => new Set(keys).add(key));
    try {
      if (!(await onLinkMatch(match, file))) {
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

  const renderRow = (row: OutgoingRow) => {
    switch (row.kind) {
      case "section":
        return (
          <OutgoingSectionHeaderRow
            row={row}
            onToggle={() => {
              if (row.id === "links") {
                setLinksCollapsed((collapsed) => !collapsed);
              } else {
                toggleUnlinked();
              }
            }}
          />
        );
      case "link":
        return (
          <OutgoingLinkRowView
            row={row}
            onOpen={() => onOpenLink(row.entry)}
          />
        );
      case "match": {
        const linkingForRow = new Set<string>();
        for (const file of row.match.files) {
          if (
            linkingKeys.has(
              `${file}:${row.match.line}:${row.match.startColumn}`,
            )
          ) {
            linkingForRow.add(file);
          }
        }
        return (
          <OutgoingMatchRowView
            row={row}
            linking={linkingForRow}
            onOpen={() => onOpenMatch(row.match)}
            onLink={(file) => void handleLinkMatch(row.match, file)}
          />
        );
      }
      case "empty":
        return (
          <p className="flex h-full items-center pl-5 sat-type-label text-[var(--sat-text-muted)]">
            {row.message}
          </p>
        );
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--sat-surface-2)]">
      <div className="flex h-8 shrink-0 items-center gap-2 border-b border-[var(--sat-layout-border)] px-2">
        <span className="sat-type-label font-medium uppercase tracking-wider text-[var(--sat-text-muted)]">
          Outgoing links
        </span>
        {!loading && !loadError && summary !== "" && (
          <span className="ml-auto sat-type-label tabular-nums text-[var(--sat-text-muted)]">
            {summary}
          </span>
        )}
      </div>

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
          Loading outgoing links…
        </p>
      ) : loadError ? (
        <p
          role="alert"
          className="px-4 py-3 sat-type-compact text-[var(--sat-state-danger)]"
        >
          Could not load outgoing links.
        </p>
      ) : (
        <div
          ref={parentRef}
          className="min-h-0 flex-1 overflow-auto px-1 pb-2"
          data-testid="outgoing-links-list"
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
                      : row.kind === "link"
                        ? `link:${row.entry.resolvedPath ?? row.entry.rawTarget}:${row.entry.subpath}`
                        : row.kind === "empty"
                          ? `empty:${row.id}`
                          : `match:${row.match.line}:${row.match.startColumn}`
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
