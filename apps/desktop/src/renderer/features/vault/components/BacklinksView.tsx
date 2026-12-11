import { Icon } from "@workspace/ui/components/icons";
import { SearchInput } from "@workspace/ui/components/ui/search-input";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useMemo, useRef, useState, type FC } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import type { BacklinkEntry, BacklinkMention } from "../types";
import {
  buildBacklinksRows,
  type BacklinksRow,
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [linkedCollapsed, setLinkedCollapsed] = useState(false);
  const [fallbackUnlinkedExpanded, setFallbackUnlinkedExpanded] = useState(
    unlinkedExpanded,
  );
  const [linkingKeys, setLinkingKeys] = useState<Set<string>>(new Set());
  const [linkError, setLinkError] = useState<string | null>(null);

  const unlinkedOpen = onToggleUnlinked
    ? unlinkedExpanded
    : fallbackUnlinkedExpanded;
  const toggleUnlinked = useCallback(() => {
    if (onToggleUnlinked) onToggleUnlinked();
    else setFallbackUnlinkedExpanded((open) => !open);
  }, [onToggleUnlinked]);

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
  const filtering = filter.trim().length > 0;

  const handleLinkMention = useCallback(
    async (entry: BacklinkEntry, mention: BacklinkMention): Promise<void> => {
      const key = `${entry.path}:${mention.line}`;
      setLinkError(null);
      setLinkingKeys((keys) => new Set(keys).add(key));
      try {
        if (!(await onLinkMention(entry.path, mention))) {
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
    [onLinkMention],
  );

  const handleOpenNote = useCallback(
    (path: string, line?: number) =>
      line === undefined ? onOpenNote(path) : onOpenNote(path, line),
    [onOpenNote],
  );

  const handleToggleSection = useCallback(
    (sectionId: string) => {
      if (sectionId === "linked") {
        setLinkedCollapsed((collapsed) => !collapsed);
      } else {
        toggleUnlinked();
      }
    },
    [toggleUnlinked],
  );

  const renderRow = (row: BacklinksRow) => {
    switch (row.kind) {
      case "section":
        return <BacklinkSectionRow row={row} onToggle={handleToggleSection} />;
      case "note":
        return <BacklinkNoteRow row={row} onOpen={handleOpenNote} />;
      case "mention":
        return <BacklinkMentionRow row={row} onOpen={handleOpenNote} />;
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
            onOpen={handleOpenNote}
            onLink={handleLinkMention}
          />
        );
      }
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--sat-surface-2)]">
      {hasAnyMentions && (
        <div className="flex h-8 shrink-0 items-center justify-center px-2">
          <ToolbarIconButton
            label={searchOpen ? "Hide backlinks filter" : "Filter backlinks"}
            ariaLabel="Toggle backlinks filter"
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

      {hasAnyMentions && searchOpen && (
        <div className="shrink-0 px-2 py-1.5">
          <SearchInput
            aria-label="Filter backlinks"
            placeholder="Filter mentions…"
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
