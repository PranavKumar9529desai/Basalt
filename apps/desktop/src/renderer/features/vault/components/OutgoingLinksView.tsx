import { Icon } from "@workspace/ui/components/icons";
import { SearchInput } from "@workspace/ui/components/ui/search-input";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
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
import {
  buildOutgoingRows,
  type OutgoingRow,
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

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
    paddingStart: 4,
    paddingEnd: 32,
  });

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
    (entry: OutgoingLinkEntry) => onOpenLink(entry),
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
      {hasAnyItems && (
        <div className="flex h-8 shrink-0 items-center justify-center px-2">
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
        </div>
      )}

      {hasAnyItems && searchOpen && (
        <div className="shrink-0 px-2 py-1.5">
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
