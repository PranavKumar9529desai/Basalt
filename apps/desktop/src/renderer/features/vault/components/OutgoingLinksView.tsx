import { Icon } from "@workspace/ui/components/icons";
import { SearchInput } from "@workspace/ui/components/ui/search-input";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import { Button } from "@workspace/ui/components/ui/button";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FC,
} from "react";
import type { OutgoingLinkEntry, OutgoingUnlinkedMatch } from "../types";
import { buildOutgoingRows, type OutgoingRow } from "../lib/outgoingRows";
import {
  OutgoingLinkRowView,
  OutgoingMatchRowView,
  OutgoingSectionHeaderRow,
} from "./OutgoingLinksRow";

const ROW_HEIGHT = 26;
/** Unlinked rows carry a single-line chip sub-row under the excerpt. */
const MATCH_ROW_HEIGHT = 52;

function rowHeight(row: OutgoingRow | undefined): number {
  return row?.kind === "match" ? MATCH_ROW_HEIGHT : ROW_HEIGHT;
}

interface OutgoingLinksViewProps {
  /** Unique outgoing links of the active note, in first-occurrence order. */
  links: OutgoingLinkEntry[];
  loading?: boolean;
  loadError?: boolean;
  unlinkedMentions: OutgoingUnlinkedMatch[];
  unlinkedExpanded?: boolean;
  onToggleUnlinked?: () => void;
  onOpenLink: (entry: OutgoingLinkEntry) => void | Promise<boolean>;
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
  const [filter, setFilter] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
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
  const toggleUnlinked = useCallback(() => {
    if (onToggleUnlinked) onToggleUnlinked();
    else setFallbackUnlinkedExpanded((open) => !open);
  }, [onToggleUnlinked]);

  const rows = useMemo(
    () =>
      buildOutgoingRows({
        links,
        unlinked: unlinkedMentions,
        filter,
        linksCollapsed,
        unlinkedCollapsed: !unlinkedOpen,
      }),
    [links, unlinkedMentions, filter, linksCollapsed, unlinkedOpen],
  );

  const hasAnyItems = links.length > 0 || unlinkedMentions.length > 0;
  const filtering = filter.trim().length > 0;
  const allCollapsed = linksCollapsed && !unlinkedOpen;

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: (index) => rowHeight(rows[index]),
    overscan: 12,
    paddingStart: 4,
    paddingEnd: 32,
  });

  // Row kinds change height (link 26 / match 52); a filter swap at the same
  // index would otherwise keep the old estimate.
  useEffect(() => {
    rowVirtualizer.measure();
  }, [rows, rowVirtualizer]);

  const handleLinkMatch = useCallback(
    async (match: OutgoingUnlinkedMatch, file: string): Promise<void> => {
      const key = `${file}:${match.line}:${match.startColumn}`;
      setLinkError(null);
      setLinkingKeys((keys) => new Set(keys).add(key));
      try {
        if (!(await onLinkMatch(match, file))) {
          setLinkError(
            "Mention changed or editor unavailable. Reopen and retry.",
          );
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
    },
    [onLinkMatch],
  );

  const handleOpenMatch = useCallback(
    (match: OutgoingUnlinkedMatch) => onOpenMatch(match),
    [onOpenMatch],
  );

  const handleOpenLink = useCallback(
    async (entry: OutgoingLinkEntry): Promise<boolean> => {
      try {
        const opened = await onOpenLink(entry);
        if (opened === false) {
          setLinkError(
            `Couldn't create "${entry.rawTarget}" \u2014 the name may not be a valid path.`,
          );
          return false;
        }
        return true;
      } catch {
        setLinkError(
          `Couldn't create "${entry.rawTarget}" \u2014 the name may not be a valid path.`,
        );
        return false;
      }
    },
    [onOpenLink],
  );

  const handleToggleSection = useCallback(
    (sectionId: string) => {
      if (sectionId === "links") {
        setLinksCollapsed((collapsed) => !collapsed);
      } else {
        toggleUnlinked();
      }
    },
    [toggleUnlinked],
  );

  const handleToggleAll = useCallback(() => {
    if (allCollapsed) {
      setLinksCollapsed(false);
      if (!unlinkedOpen) toggleUnlinked();
    } else {
      setLinksCollapsed(true);
      if (unlinkedOpen) toggleUnlinked();
    }
  }, [allCollapsed, unlinkedOpen, toggleUnlinked]);

  const renderRow = (row: OutgoingRow) => {
    switch (row.kind) {
      case "section":
        return (
          <OutgoingSectionHeaderRow row={row} onToggle={handleToggleSection} />
        );
      case "link":
        return <OutgoingLinkRowView row={row} onOpen={handleOpenLink} />;
      case "match":
        return (
          <OutgoingMatchRowView
            row={row}
            linking={linkingKeys}
            onOpen={handleOpenMatch}
            onLink={handleLinkMatch}
          />
        );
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
      <div className="flex h-8 shrink-0 items-center justify-between gap-2 px-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate sat-type-body font-medium text-[var(--sat-text-primary)]">
            Outgoing links
          </span>
          <span
            className="shrink-0 sat-type-micro tabular-nums text-[var(--sat-text-muted)]"
            data-testid="outgoing-links-count"
          >
            {links.length}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <ToolbarIconButton
            label={
              searchOpen
                ? "Hide outgoing links filter"
                : "Filter outgoing links"
            }
            ariaLabel="Toggle outgoing links filter"
            size="icon"
            className="size-6"
            icon={<Icon name="search" size={14} stroke={1.5} />}
            active={searchOpen || filtering}
            pressed={searchOpen}
            onClick={() => {
              setSearchOpen((open) => {
                if (open) setFilter("");
                return !open;
              });
            }}
          />
          <ToolbarIconButton
            label={
              allCollapsed ? "Expand all sections" : "Collapse all sections"
            }
            size="icon"
            className="size-6"
            icon={
              <Icon
                name={allCollapsed ? "fold-down" : "fold"}
                size={14}
                stroke={1.5}
              />
            }
            onClick={handleToggleAll}
          />
        </div>
      </div>

      {searchOpen && (
        <div className="shrink-0 px-2 pb-1.5">
          <SearchInput
            aria-label="Filter outgoing links"
            placeholder="Filter outgoing links…"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onClear={() => setFilter("")}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setSearchOpen(false);
                setFilter("");
              }
            }}
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the filter mounts focused; Escape closes it
            autoFocus
          />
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
          Loading outgoing links…
        </p>
      ) : loadError ? (
        <p
          role="alert"
          className="px-4 py-3 sat-type-compact text-[var(--sat-state-danger)]"
        >
          Could not load outgoing links.
        </p>
      ) : !hasAnyItems ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 px-6 pb-8 text-center text-[var(--sat-text-muted)]">
          <Icon name="link" size={28} className="mb-1 opacity-40" />
          <p className="sat-type-compact font-medium text-[var(--sat-text-primary)]">
            No outgoing links
          </p>
          <p className="max-w-48 sat-type-label leading-relaxed">
            Links you add to this note will appear here.
          </p>
        </div>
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
                    height: rowHeight(row),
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
