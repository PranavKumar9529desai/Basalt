import { Icon } from "@workspace/ui/components/icons";
import { SearchInput } from "@workspace/ui/components/ui/search-input";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { dirname } from "@workspace/ui";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useCallback, useMemo, useRef, useState, type FC } from "react";
import { Button } from "@workspace/ui/components/ui/button";
import type { BacklinkEntry, BacklinkMention } from "../types";
import {
  buildBacklinksRows,
  type BacklinkSort,
  type BacklinksRow,
} from "../lib/backlinkRows";
import {
  BacklinkFolderRow,
  BacklinkHintRow,
  BacklinkMentionRow,
  BacklinkMoreMentionsRow,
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
 * Right-dock backlinks panel: linked notes grouped by folder with mentions
 * collapsed per note by default, then unlinked mentions with a link action.
 * One virtualized scroll owns both sections; each folds from its header.
 */
export const BacklinksView: FC<BacklinksViewProps> = ({
  backlinks,
  loading = false,
  loadError = false,
  unlinkedMentions,
  unlinkedExpanded = false,
  onToggleUnlinked,
  onOpenNote,
  onLinkMention,
}) => {
  const parentRef = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [sort, setSort] = useState<BacklinkSort>("name");
  const [linkedCollapsed, setLinkedCollapsed] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(
    new Set(),
  );
  const [expandedNotes, setExpandedNotes] = useState<Set<string>>(new Set());
  const [showAllMentions, setShowAllMentions] = useState<Set<string>>(
    new Set(),
  );
  const [fallbackUnlinkedExpanded, setFallbackUnlinkedExpanded] =
    useState(unlinkedExpanded);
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
        sort,
        collapsedFolders,
        expandedNotes,
        showAllMentions,
      }),
    [
      backlinks,
      unlinkedMentions,
      filter,
      linkedCollapsed,
      unlinkedOpen,
      sort,
      collapsedFolders,
      expandedNotes,
      showAllMentions,
    ],
  );

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
    paddingStart: 4,
    paddingEnd: 32,
  });

  const hasAnyMentions = backlinks.length > 0 || unlinkedMentions.length > 0;
  const filtering = filter.trim().length > 0;
  const linkedSection = rows.find(
    (row) => row.kind === "section" && row.id === "linked",
  );
  const totalCount =
    linkedSection?.kind === "section"
      ? (linkedSection.count ?? 0)
      : filtering
        ? 0
        : backlinks.length;

  const allFolders = useMemo(
    () => [...new Set(backlinks.map((entry) => dirname(entry.path)))],
    [backlinks],
  );
  const allCollapsed =
    allFolders.length > 0 &&
    expandedNotes.size === 0 &&
    allFolders.every((folder) => collapsedFolders.has(folder));

  const handleCollapseAll = useCallback(() => {
    if (allCollapsed) {
      setCollapsedFolders(new Set());
      setExpandedNotes(new Set());
      setShowAllMentions(new Set());
    } else {
      setCollapsedFolders(new Set(allFolders));
      setExpandedNotes(new Set());
      setShowAllMentions(new Set());
    }
  }, [allCollapsed, allFolders]);

  const handleToggleFolder = useCallback((folder: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folder)) next.delete(folder);
      else next.add(folder);
      return next;
    });
  }, []);

  const handleToggleNote = useCallback((path: string) => {
    setExpandedNotes((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const handleShowAllMentions = useCallback((path: string) => {
    setShowAllMentions((prev) => new Set(prev).add(path));
  }, []);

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
      case "folder":
        return <BacklinkFolderRow row={row} onToggle={handleToggleFolder} />;
      case "note":
        return (
          <BacklinkNoteRow
            row={row}
            onOpen={handleOpenNote}
            onToggleMentions={handleToggleNote}
          />
        );
      case "mention":
        return <BacklinkMentionRow row={row} onOpen={handleOpenNote} />;
      case "more-mentions":
        return (
          <BacklinkMoreMentionsRow
            row={row}
            onShowAll={handleShowAllMentions}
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
            onOpen={handleOpenNote}
            onLink={handleLinkMention}
          />
        );
      }
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-[var(--sat-surface-2)]">
      <div className="flex h-8 shrink-0 items-center justify-between px-2">
        <div className="flex items-baseline gap-1.5">
          <span className="sat-type-body font-medium text-[var(--sat-text-primary)]">
            Backlinks
          </span>
          <span
            data-testid="backlinks-total-count"
            className="sat-type-micro tabular-nums text-[var(--sat-text-muted)]"
          >
            {totalCount}
          </span>
        </div>
        {hasAnyMentions && (
          <div className="flex items-center gap-0.5">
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
            <DropdownMenu>
              <ToolbarIconButton
                label="Sort backlinks"
                size="icon"
                className="size-6"
                icon={<Icon name="arrows-sort" size={14} stroke={1.5} />}
                composeTrigger={(trigger) => (
                  <DropdownMenuTrigger render={trigger} />
                )}
              />
              <DropdownMenuContent
                align="end"
                className="w-44 sat-type-compact bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)]"
              >
                <DropdownMenuItem
                  onClick={() => setSort("name")}
                  className="flex items-center justify-between sat-type-compact"
                >
                  <span>Note name</span>
                  {sort === "name" && <Icon name="check" size={13} />}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setSort("mentions")}
                  className="flex items-center justify-between sat-type-compact"
                >
                  <span>Most mentions</span>
                  {sort === "mentions" && <Icon name="check" size={13} />}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <ToolbarIconButton
              label={allCollapsed ? "Expand all" : "Collapse all"}
              size="icon"
              className="size-6"
              icon={
                allCollapsed ? (
                  <Icon name="fold-down" size={14} stroke={1.5} />
                ) : (
                  <Icon name="fold" size={14} stroke={1.5} />
                )
              }
              onClick={handleCollapseAll}
            />
          </div>
        )}
      </div>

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
      ) : !hasAnyMentions ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 px-6 pb-8 text-center sat-type-compact text-[var(--sat-text-muted)]">
          <Icon
            name="link"
            size={28}
            className="mb-1 opacity-40 text-[var(--sat-text-muted)]"
          />
          <p className="font-medium text-[var(--sat-text-primary)]">
            No backlinks
          </p>
          <p className="max-w-44 sat-type-label leading-relaxed">
            Notes that link to this one will appear here.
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
                      : row.kind === "folder"
                        ? `folder:${row.folder}`
                        : row.kind === "note"
                          ? `note:${row.entry.path}`
                          : row.kind === "hint"
                            ? `hint:${row.entry.path}`
                            : row.kind === "empty"
                              ? "empty:linked"
                              : row.kind === "more-mentions"
                                ? `more:${row.entry.path}`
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
