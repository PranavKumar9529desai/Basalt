import { Icon } from "@workspace/ui/components/icons";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { SearchInput } from "@workspace/ui/components/ui/search-input";
import { Separator } from "@workspace/ui/components/ui/separator";
import { cn } from "@workspace/ui/lib/utils";
import { useCallback, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useSearch } from "../lib/useSearch";
import { buildDockSearchRows, countMatchRows } from "../lib/resultRows";
import { useSearchFreshness } from "../lib/useSearchFreshness";
import type { FileMatch, SearchAppLike, SearchOptions, SearchSortOrder } from "../types";
import { DockFileHeaderRow, DockMatchRow } from "./DockSearchRows";
import { SearchOptionToggles } from "./SearchOptionToggles";

interface DockSearchProps {
  onOpenNote: (path: string, line?: number) => void;
  onBookmarkSearch?: (query: string) => void;
  /** App hub slice; when supplied, typed batches re-run the dock query. */
  app?: SearchAppLike | null;
}

export function DockSearch({
  onOpenNote,
  onBookmarkSearch,
  app,
}: DockSearchProps) {
  useSearchFreshness(app);
  const search = app?.search;
  const noop = useCallback(() => {}, []);
  const noopAsync = useCallback(async () => {}, []);
  const emptyMatches = useMemo<FileMatch[]>(() => [], []);
  const emptyOptions = useMemo<SearchOptions>(() => ({}), []);
  const dockSearchQuery = useSearch(search, (s) => s.dockSearchQuery, "");
  const dockSearchResults = useSearch(search, (s) => s.dockSearchResults, emptyMatches);
  const dockSearchTotalHits = useSearch(search, (s) => s.dockSearchTotalHits, 0);
  const isDockSearchLoading = useSearch(search, (s) => s.isDockSearchLoading, false);
  const dockSearchError = useSearch(search, (s) => s.dockSearchError, null);
  const dockSortOrder = useSearch<SearchSortOrder>(search, (s) => s.dockSortOrder, "relevance");
  const dockCollapseAll = useSearch(search, (s) => s.dockCollapseAll, false);
  const dockShowMoreContext = useSearch(search, (s) => s.dockShowMoreContext, false);
  const setDockSearchQuery = useSearch(search, (s) => s.setDockSearchQuery, noop);
  const runDockSearch = useSearch(search, (s) => s.runDockSearch, noopAsync);
  const setDockSortOrder = useSearch(search, (s) => s.setDockSortOrder, noop);
  const toggleDockCollapseAll = useSearch(search, (s) => s.toggleDockCollapseAll, noop);
  const toggleDockShowMoreContext = useSearch(search, (s) => s.toggleDockShowMoreContext, noop);
  const clearDockSearch = useSearch(search, (s) => s.clearDockSearch, noop);
  const searchOptions = useSearch(search, (s) => s.searchOptions, emptyOptions);
  const toggleSearchOption = useSearch(search, (s) => s.toggleSearchOption, noop);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [collapsedFiles, setCollapsedFiles] = useState<Record<string, boolean>>(
    {},
  );
  const handleQueryChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const q = e.target.value;
      setDockSearchQuery(q);
      void runDockSearch(q);
    },
    [setDockSearchQuery, runDockSearch],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        void runDockSearch(dockSearchQuery);
      }
    },
    [dockSearchQuery, runDockSearch],
  );



  // Sort results based on dockSortOrder
  const sortedResults = useMemo(() => {
    const list = [...dockSearchResults];
    switch (dockSortOrder) {
      case "name-asc":
        return list.sort((a, b) => a.title.localeCompare(b.title));
      case "name-desc":
        return list.sort((a, b) => b.title.localeCompare(a.title));
      case "matches-desc":
        return list.sort((a, b) => b.matches.length - a.matches.length);
      case "matches-asc":
        return list.sort((a, b) => a.matches.length - b.matches.length);
      case "relevance":
      default:
        return list.sort((a, b) => b.score - a.score);
    }
  }, [dockSearchResults, dockSortOrder]);

  const totalLineMatches = useMemo(
    () => countMatchRows(dockSearchResults),
    [dockSearchResults],
  );

  const toggleFileCollapse = useCallback((path: string) => {
    setCollapsedFiles((prev) => ({ ...prev, [path]: !prev[path] }));
  }, []);

  const handleCopyResults = useCallback(async () => {
    if (sortedResults.length === 0) return;
    const markdown = sortedResults
      .map((f) => `- [[${f.title}]] (${f.matches.length} matches)`)
      .join("\n");
    await navigator.clipboard.writeText(markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [sortedResults]);

  const handleBookmark = useCallback(() => {
    const q = dockSearchQuery.trim();
    if (q && onBookmarkSearch) {
      onBookmarkSearch(q);
    }
  }, [dockSearchQuery, onBookmarkSearch]);

  const isFileCollapsed = useCallback(
    (path: string) => {
      if (dockCollapseAll) {
        return collapsedFiles[path] !== false;
      }
      return Boolean(collapsedFiles[path]);
    },
    [dockCollapseAll, collapsedFiles],
  );

  const rows = useMemo(
    () => buildDockSearchRows(sortedResults, isFileCollapsed),
    [sortedResults, isFileCollapsed],
  );

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => {
      const row = rows[index];
      if (!row || row.kind === "file-header") return 30;
      return (
        26 +
        (dockShowMoreContext
          ? (row.match.contextBefore.length + row.match.contextAfter.length) * 18
          : 0)
      );
    },
    overscan: 10,
    initialRect: { width: 320, height: 600 },
  });

  const handleOpen = useCallback(
    (path: string, line?: number) => onOpenNote(path, line),
    [onOpenNote],
  );

  return (
    <div className="flex h-full min-h-0 flex-col text-[var(--sat-text-primary)]">
      {/* Top Search Controls */}
      <div className="flex flex-col gap-1.5 px-2 pt-2 pb-1">
        <SearchInput
          aria-label="Search in vault (dock)"
          placeholder="Search in vault…"
          value={dockSearchQuery}
          onChange={handleQueryChange}
          onKeyDown={handleKeyDown}
          clearLabel="Clear search query"
          onClear={clearDockSearch}
          size="default"
          groupClassName="h-7"
        />

        {/* Action Toolbar */}
        <div className="flex items-center justify-between text-[var(--sat-text-muted)]">
          <div className="flex items-center gap-0.5">
            <SearchOptionToggles
              searchOptions={searchOptions}
              toggleSearchOption={toggleSearchOption}
            />
            <Separator orientation="vertical" className="mx-0.5 h-3.5 bg-[var(--sat-layout-border)]" />
            <ToolbarIconButton
              size="icon"
              label={dockCollapseAll ? "Expand all results" : "Collapse all results"}
              onClick={toggleDockCollapseAll}
              disabled={sortedResults.length === 0}
              className="h-6 w-6 hover:bg-[var(--sat-surface-2)] disabled:opacity-30"
              icon={
                dockCollapseAll ? (
                  <Icon name="fold-down" size={14} />
                ) : (
                  <Icon name="fold" size={14} />
                )
              }
            />
            <ToolbarIconButton
              size="icon"
              label="Show more context"
              onClick={toggleDockShowMoreContext}
              className={cn(
                "h-6 w-6 hover:bg-[var(--sat-surface-2)]",
                dockShowMoreContext &&
                  "bg-[var(--sat-surface-2)] text-[var(--sat-accent-primary)]",
              )}
              icon={<Icon name="notes" size={14} />}
            />

            <DropdownMenu>
              <ToolbarIconButton
                label="Change sort order"
                size="icon"
                className="h-6 w-6 hover:bg-[var(--sat-surface-2)]"
                icon={<Icon name="arrows-sort" size={14} />}
                composeTrigger={(trigger) => (
                  <DropdownMenuTrigger render={trigger} />
                )}
              />
              <DropdownMenuContent
                align="start"
                className="w-44 sat-type-compact bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)]"
              >
                <DropdownMenuItem
                  onClick={() => setDockSortOrder("relevance")}
                  className="flex items-center justify-between sat-type-compact"
                >
                  <span>Relevance</span>
                  {dockSortOrder === "relevance" && <Icon name="check" size={13} />}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setDockSortOrder("name-asc")}
                  className="flex items-center justify-between sat-type-compact"
                >
                  <span>File name (A to Z)</span>
                  {dockSortOrder === "name-asc" && <Icon name="check" size={13} />}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setDockSortOrder("name-desc")}
                  className="flex items-center justify-between sat-type-compact"
                >
                  <span>File name (Z to A)</span>
                  {dockSortOrder === "name-desc" && <Icon name="check" size={13} />}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setDockSortOrder("matches-desc")}
                  className="flex items-center justify-between sat-type-compact"
                >
                  <span>Most matches</span>
                  {dockSortOrder === "matches-desc" && (
                    <Icon name="check" size={13} />
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setDockSortOrder("matches-asc")}
                  className="flex items-center justify-between sat-type-compact"
                >
                  <span>Least matches</span>
                  {dockSortOrder === "matches-asc" && (
                    <Icon name="check" size={13} />
                  )}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="flex items-center gap-0.5">
            {onBookmarkSearch && (
              <ToolbarIconButton
                size="icon"
                label="Bookmark this search"
                onClick={handleBookmark}
                disabled={!dockSearchQuery.trim()}
                className="h-6 w-6 hover:bg-[var(--sat-surface-2)] disabled:opacity-30"
                icon={<Icon name="bookmark" size={14} />}
              />
            )}
            <ToolbarIconButton
              size="icon"
              label="Copy search results"
              onClick={() => void handleCopyResults()}
              disabled={sortedResults.length === 0}
              className="h-6 w-6 hover:bg-[var(--sat-surface-2)] disabled:opacity-30"
              icon={
                copied ? (
                  <Icon
                    name="check"
                    size={14}
                    className="text-[var(--sat-accent-primary)]"
                  />
                ) : (
                  <Icon name="copy" size={14} />
                )
              }
            />
          </div>
        </div>

        {/* Results Count / Status */}
        {(isDockSearchLoading ||
          dockSearchError ||
          dockSearchQuery.trim().length >= 2) && (
          <div className="flex items-center gap-1.5 px-0.5 sat-type-micro text-[var(--sat-text-muted)]">
            {isDockSearchLoading ? (
              <span className="flex items-center gap-1.5">
                <Icon name="loader2" size={12} className="animate-spin" />
                <span>Searching…</span>
              </span>
            ) : dockSearchError ? (
              <span className="text-[var(--sat-state-danger)]">
                {dockSearchError}
              </span>
            ) : sortedResults.length === 0 ? (
              <span>No matches found</span>
            ) : (
              <span>
                {dockSearchTotalHits}{" "}
                {dockSearchTotalHits === 1 ? "note" : "notes"} (
                {totalLineMatches}{" "}
                {totalLineMatches === 1 ? "match" : "matches"})
              </span>
            )}
          </div>
        )}
      </div>

      {/* Results Tree List */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-1 pb-2 basalt-slim-scroll"
      >
        {rows.length > 0 && (
          <div
            style={{
              height: virtualizer.getTotalSize(),
              position: "relative",
              width: "100%",
            }}
          >
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index];
              if (!row) return null;
              if (row.kind === "file-header") {
                return (
                  <DockFileHeaderRow
                    key={row.key}
                    file={row.file}
                    collapsed={row.collapsed}
                    query={dockSearchQuery}
                    top={item.start}
                    index={item.index}
                    measureRef={virtualizer.measureElement}
                    onToggle={toggleFileCollapse}
                    onOpen={handleOpen}
                  />
                );
              }
              return (
                <DockMatchRow
                  key={row.key}
                  file={row.file}
                  match={row.match}
                  propertyOnly={row.propertyOnly}
                  query={dockSearchQuery}
                  showMoreContext={dockShowMoreContext}
                  top={item.start}
                  index={item.index}
                  measureRef={virtualizer.measureElement}
                  onOpen={handleOpen}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
