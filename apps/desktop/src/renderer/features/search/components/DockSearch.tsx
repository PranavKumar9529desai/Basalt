import { Icon } from "@workspace/ui/components/icons";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { Button } from "@workspace/ui/components/ui/button";
import { ToolbarIconButton } from "@workspace/ui/components/toolbar-icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { Input } from "@workspace/ui/components/ui/input";
import { Separator } from "@workspace/ui/components/ui/separator";
import { cn } from "@workspace/ui/lib/utils";
import { useCallback, useMemo, useState } from "react";
import { useSearchStore } from "../store";
import { countMatchRows } from "../lib/resultRows";
import type { FileMatch } from "../types";
import { LeafIcon } from "./LeafIcon";
import { getDocumentBadge } from "../lib/documentBadge";
import { SearchOptionToggles } from "./SearchOptionToggles";

interface DockSearchProps {
  onOpenNote: (path: string, line?: number) => void;
  onBookmarkSearch?: (query: string) => void;
}

export function DockSearch({
  onOpenNote,
  onBookmarkSearch,
}: DockSearchProps) {
  const dockSearchQuery = useSearchStore((s) => s.dockSearchQuery);
  const dockSearchResults = useSearchStore((s) => s.dockSearchResults);
  const dockSearchTotalHits = useSearchStore((s) => s.dockSearchTotalHits);
  const isDockSearchLoading = useSearchStore((s) => s.isDockSearchLoading);
  const dockSearchError = useSearchStore((s) => s.dockSearchError);
  const dockSortOrder = useSearchStore((s) => s.dockSortOrder);
  const dockCollapseAll = useSearchStore((s) => s.dockCollapseAll);
  const dockShowMoreContext = useSearchStore((s) => s.dockShowMoreContext);
  const setDockSearchQuery = useSearchStore((s) => s.setDockSearchQuery);
  const runDockSearch = useSearchStore((s) => s.runDockSearch);
  const setDockSortOrder = useSearchStore((s) => s.setDockSortOrder);
  const toggleDockCollapseAll = useSearchStore((s) => s.toggleDockCollapseAll);
  const toggleDockShowMoreContext = useSearchStore((s) => s.toggleDockShowMoreContext);
  const clearDockSearch = useSearchStore((s) => s.clearDockSearch);
  const searchOptions = useSearchStore((s) => s.searchOptions);
  const toggleSearchOption = useSearchStore((s) => s.toggleSearchOption);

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

  const isFileCollapsed = (path: string) => {
    if (dockCollapseAll) {
      return collapsedFiles[path] !== false;
    }
    return Boolean(collapsedFiles[path]);
  };

  return (
    <div className="flex h-full min-h-0 flex-col text-[var(--sat-text-primary)]">
      {/* Top Search Controls */}
      <div className="flex flex-col gap-1.5 p-2 border-b border-[var(--sat-layout-border)]">
        <div className="relative flex items-center">
          <Icon name="search"
            size={14}
            className="pointer-events-none absolute left-2.5 text-[var(--sat-text-muted)]"
          />
          <Input
            value={dockSearchQuery}
            onChange={handleQueryChange}
            onKeyDown={handleKeyDown}
            placeholder="Search in vault…"
            className="h-8 pl-8 pr-7 sat-type-compact bg-[var(--sat-surface-1)] dark:bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)] focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)] placeholder:text-[var(--sat-text-muted)]"
          />
          {dockSearchQuery && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={clearDockSearch}
              aria-label="Clear search query"
              className="absolute right-1 top-1/2 -translate-y-1/2 h-6 w-6 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
            >
              <Icon name="x" size={13} />
            </Button>
          )}
        </div>

        {/* Action Toolbar */}
        <div className="flex items-center justify-between text-[var(--sat-text-muted)]">
          <div className="flex items-center gap-0.5">
            <ToolbarIconButton
              size="icon"
              label={dockCollapseAll ? "Expand all results" : "Collapse all results"}
              onClick={toggleDockCollapseAll}
              className="h-6 w-6 hover:bg-[var(--sat-surface-2)]"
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
            <Separator orientation="vertical" className="mx-0.5 h-4 bg-[var(--sat-layout-border)]" />
            <SearchOptionToggles
              searchOptions={searchOptions}
              toggleSearchOption={toggleSearchOption}
            />

            <DropdownMenu>
              <ToolbarIconButton
                label="Change sort order"
                render={
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]"
                        aria-label="Change sort order"
                      >
                        <Icon name="arrows-sort" size={14} />
                      </Button>
                    }
                  />
                }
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
                  <Icon name="check"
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
        <div className="flex items-center gap-1.5 px-0.5 sat-type-label text-[var(--sat-text-muted)]">
          {isDockSearchLoading ? (
            <span className="flex items-center gap-1.5">
              <Icon name="loader2" size={12} className="animate-spin" />
              <span>Searching…</span>
            </span>
          ) : dockSearchError ? (
            <span className="text-[var(--sat-state-danger)]">
              {dockSearchError}
            </span>
          ) : dockSearchQuery.trim().length < 2 ? (
            <span>Type at least 2 characters to search</span>
          ) : sortedResults.length === 0 ? (
            <span>No matches found</span>
          ) : (
            <span>
              {dockSearchTotalHits} {dockSearchTotalHits === 1 ? "note" : "notes"} (
              {totalLineMatches} {totalLineMatches === 1 ? "match" : "matches"}
              )
            </span>
          )}
        </div>
      </div>

      {/* Results Tree List */}
      <div className="flex-1 min-h-0 overflow-y-auto px-1 py-1 basalt-slim-scroll">
        {sortedResults.map((file) => {
          const collapsed = isFileCollapsed(file.path);
          return (
            <FileResultSection
              key={file.path}
              file={file}
              collapsed={collapsed}
              query={dockSearchQuery}
              showMoreContext={dockShowMoreContext}
              onToggleCollapse={() => toggleFileCollapse(file.path)}
              onOpenNote={onOpenNote}
            />
          );
        })}
      </div>
    </div>
  );
}

interface FileResultSectionProps {
  file: FileMatch;
  collapsed: boolean;
  query: string;
  showMoreContext: boolean;
  onToggleCollapse: () => void;
  onOpenNote: (path: string, line?: number) => void;
}

function FileResultSection({
  file,
  collapsed,
  query,
  showMoreContext,
  onToggleCollapse,
  onOpenNote,
}: FileResultSectionProps) {
  const badge = getDocumentBadge(file.path);
  return (
    <div className="group mb-1 rounded">
      {/* File row */}
      <div className="flex items-center gap-0.5 px-1 py-0.5 rounded hover:bg-[var(--sat-surface-1)] sat-type-compact select-none">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={(e) => {
            e.stopPropagation();
            onToggleCollapse();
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
          onClick={() => onOpenNote(file.path)}
          className="flex flex-1 items-center gap-1.5 min-w-0 text-left h-auto py-1 px-1 justify-start font-normal hover:bg-transparent"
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

      {/* Match Snippets */}
      {!collapsed && (
        <div className="ml-4 pl-1.5 border-l border-[var(--sat-layout-border)] space-y-0.5 mt-0.5">
          {file.matches.length === 0 ? (
            <Button
              key="property-only"
              type="button"
              variant="ghost"
              onClick={() => onOpenNote(file.path, 0)}
              className="w-full text-left px-2 py-1 h-auto rounded sat-type-label leading-snug hover:bg-[var(--sat-surface-1)] hover:text-[var(--sat-text-primary)] text-[var(--sat-text-muted)] group/match transition-colors block justify-start font-normal"
            >
              <div className="flex items-center gap-1 sat-type-micro tabular-nums text-[var(--sat-text-muted)] opacity-70">
                <span>•</span>
              </div>
              <div className="truncate text-[var(--sat-text-primary)] sat-type-label">
                Matched by tag or property
              </div>
            </Button>
          ) : (
            file.matches.map((match) => (
            <Button
              key={`${match.lineNumber}-${match.text}`}
              type="button"
              variant="ghost"
              onClick={() => onOpenNote(file.path, match.lineNumber)}
              className="w-full text-left px-2 py-1 h-auto rounded sat-type-label leading-snug hover:bg-[var(--sat-surface-1)] hover:text-[var(--sat-text-primary)] text-[var(--sat-text-muted)] group/match transition-colors block justify-start font-normal"
            >
              <div className="flex items-center gap-1 sat-type-micro tabular-nums text-[var(--sat-text-muted)] opacity-70">
                <span>Ln {match.lineNumber}</span>
              </div>

              {showMoreContext && match.contextBefore.length > 0 && (
                <div className="sat-type-micro opacity-60 font-mono truncate">
                  {match.contextBefore.map((c) => (
                    <div key={c.lineNumber} className="truncate">
                      {c.text}
                    </div>
                  ))}
                </div>
              )}

              <div className="truncate text-[var(--sat-text-primary)] font-mono sat-type-label">
                <HighlightedText text={match.text} query={query} />
              </div>

              {showMoreContext && match.contextAfter.length > 0 && (
                <div className="sat-type-micro opacity-60 font-mono truncate">
                  {match.contextAfter.map((c) => (
                    <div key={c.lineNumber} className="truncate">
                      {c.text}
                    </div>
                  ))}
                </div>
              )}
            </Button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
