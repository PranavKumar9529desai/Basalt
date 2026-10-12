import {
  IconArrowsSort,
  IconBookmark,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconCopy,
  IconFold,
  IconFoldDown,
  IconLoader2,
  IconNotes,
  IconSearch,
  IconX,
} from "@tabler/icons-react";
import { HighlightedText } from "@workspace/ui/components/palette-shell";
import { Button } from "@workspace/ui/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/ui/dropdown-menu";
import { Input } from "@workspace/ui/components/ui/input";
import { cn } from "@workspace/ui/lib/utils";
import { useCallback, useMemo, useState } from "react";
import { useSearchStore } from "../store";
import { countMatches } from "../lib/searchApi";
import type { FileMatch } from "../types";
import { LeafIcon } from "./LeafIcon";

interface DockSearchProps {
  onOpenNote: (path: string, line?: number) => void;
  onBookmarkSearch?: (query: string) => void;
}

export function DockSearch({
  onOpenNote,
  onBookmarkSearch,
}: DockSearchProps) {
  const {
    dockSearchQuery,
    dockSearchResults,
    dockSearchTotalHits,
    isDockSearchLoading,
    dockSearchError,
    dockSortOrder,
    dockCollapseAll,
    dockShowMoreContext,
    setDockSearchQuery,
    runDockSearch,
    setDockSortOrder,
    toggleDockCollapseAll,
    toggleDockShowMoreContext,
    clearDockSearch,
    searchOptions,
    toggleSearchOption,
  } = useSearchStore();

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
    () => countMatches(dockSearchResults),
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
          <IconSearch
            size={14}
            className="pointer-events-none absolute left-2.5 text-[var(--sat-text-muted)]"
          />
          <Input
            value={dockSearchQuery}
            onChange={handleQueryChange}
            onKeyDown={handleKeyDown}
            placeholder="Search in vault…"
            className="h-8 pl-8 pr-7 text-xs bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)] focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)] placeholder:text-[var(--sat-text-muted)]"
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
              <IconX size={13} />
            </Button>
          )}
        </div>

        {/* Action Toolbar */}
        <div className="flex items-center justify-between text-[var(--sat-text-muted)]">
          <div className="flex items-center gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-6 w-6 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]"
              onClick={toggleDockCollapseAll}
              title={
                dockCollapseAll
                  ? "Expand all results"
                  : "Collapse all results"
              }
            >
              {dockCollapseAll ? (
                <IconFoldDown size={14} />
              ) : (
                <IconFold size={14} />
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn(
                "h-6 w-6 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]",
                dockShowMoreContext &&
                  "bg-[var(--sat-surface-2)] text-[var(--sat-accent-primary)]",
              )}
              onClick={toggleDockShowMoreContext}
              title="Show more context"
            >
              <IconNotes size={14} />
            </Button>
            <span className="mx-0.5 h-4 w-px bg-[var(--sat-layout-border)]" aria-hidden="true" />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => toggleSearchOption("caseSensitive")}
              title="Match case (Aa)"
              aria-label="Match case"
              aria-pressed={!!searchOptions.caseSensitive}
              className={cn(
                "h-6 w-6 text-[11px] font-semibold hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]",
                searchOptions.caseSensitive
                  ? "bg-[var(--sat-surface-2)] text-[var(--sat-accent-primary)]"
                  : "text-[var(--sat-text-muted)]",
              )}
            >
              Aa
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => toggleSearchOption("wholeWord")}
              title="Match whole word"
              aria-label="Match whole word"
              aria-pressed={!!searchOptions.wholeWord}
              className={cn(
                "h-6 w-6 text-[11px] font-semibold hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]",
                searchOptions.wholeWord
                  ? "bg-[var(--sat-surface-2)] text-[var(--sat-accent-primary)]"
                  : "text-[var(--sat-text-muted)]",
              )}
            >
              W
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => toggleSearchOption("regex")}
              title="Use regular expression (.*)"
              aria-label="Use regular expression"
              aria-pressed={!!searchOptions.regex}
              className={cn(
                "h-6 w-6 text-[11px] font-semibold hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]",
                searchOptions.regex
                  ? "bg-[var(--sat-surface-2)] text-[var(--sat-accent-primary)]"
                  : "text-[var(--sat-text-muted)]",
              )}
            >
              .*
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)]"
                    title="Change sort order"
                    aria-label="Change sort order"
                  >
                    <IconArrowsSort size={14} />
                  </Button>
                }
              />
              <DropdownMenuContent
                align="start"
                className="w-44 text-xs bg-[var(--sat-surface-1)] border-[var(--sat-layout-border)]"
              >
                <DropdownMenuItem
                  onClick={() => setDockSortOrder("relevance")}
                  className="flex items-center justify-between text-xs"
                >
                  <span>Relevance</span>
                  {dockSortOrder === "relevance" && <IconCheck size={13} />}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setDockSortOrder("name-asc")}
                  className="flex items-center justify-between text-xs"
                >
                  <span>File name (A to Z)</span>
                  {dockSortOrder === "name-asc" && <IconCheck size={13} />}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setDockSortOrder("name-desc")}
                  className="flex items-center justify-between text-xs"
                >
                  <span>File name (Z to A)</span>
                  {dockSortOrder === "name-desc" && <IconCheck size={13} />}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setDockSortOrder("matches-desc")}
                  className="flex items-center justify-between text-xs"
                >
                  <span>Most matches</span>
                  {dockSortOrder === "matches-desc" && (
                    <IconCheck size={13} />
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setDockSortOrder("matches-asc")}
                  className="flex items-center justify-between text-xs"
                >
                  <span>Least matches</span>
                  {dockSortOrder === "matches-asc" && (
                    <IconCheck size={13} />
                  )}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="flex items-center gap-0.5">
            {onBookmarkSearch && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={!dockSearchQuery.trim()}
                onClick={handleBookmark}
                className="h-6 w-6 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)] disabled:opacity-30"
                title="Bookmark this search"
              >
                <IconBookmark size={14} />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={sortedResults.length === 0}
              onClick={() => void handleCopyResults()}
              className="h-6 w-6 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)] disabled:opacity-30"
              title="Copy search results"
            >
              {copied ? (
                <IconCheck
                  size={14}
                  className="text-[var(--sat-accent-primary)]"
                />
              ) : (
                <IconCopy size={14} />
              )}
            </Button>
          </div>
        </div>

        {/* Results Count / Status */}
        <div className="flex items-center gap-1.5 px-0.5 text-[11px] text-[var(--sat-text-muted)]">
          {isDockSearchLoading ? (
            <span className="flex items-center gap-1.5">
              <IconLoader2 size={12} className="animate-spin" />
              <span>Searching…</span>
            </span>
          ) : dockSearchError ? (
            <span className="text-[var(--sat-state-error)]">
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
  return (
    <div className="group mb-1 rounded">
      {/* File row */}
      <div className="flex items-center gap-0.5 px-1 py-0.5 rounded hover:bg-[var(--sat-surface-1)] text-xs select-none">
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
            <IconChevronRight size={13} />
          ) : (
            <IconChevronDown size={13} />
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
          <span className="flex-1 truncate font-medium text-[var(--sat-text-primary)] text-xs">
            <HighlightedText text={file.title} query={query} />
          </span>
          <span className="shrink-0 rounded bg-[var(--sat-surface-2)] px-1.5 py-0.2 text-[10px] tabular-nums text-[var(--sat-text-muted)]">
            {file.matches.length}
          </span>
        </Button>
      </div>

      {/* Match Snippets */}
      {!collapsed && (
        <div className="ml-4 pl-1.5 border-l border-[var(--sat-layout-border)] space-y-0.5 mt-0.5">
          {file.matches.map((match) => (
            <Button
              key={`${match.lineNumber}-${match.text}`}
              type="button"
              variant="ghost"
              onClick={() => onOpenNote(file.path, match.lineNumber)}
              className="w-full text-left px-2 py-1 h-auto rounded text-[11px] leading-snug hover:bg-[var(--sat-surface-1)] hover:text-[var(--sat-text-primary)] text-[var(--sat-text-muted)] group/match transition-colors block justify-start font-normal"
            >
              <div className="flex items-center gap-1 text-[9px] tabular-nums text-[var(--sat-text-muted)] opacity-70">
                <span>Ln {match.lineNumber}</span>
              </div>

              {showMoreContext && match.contextBefore.length > 0 && (
                <div className="text-[10px] opacity-60 font-mono truncate">
                  {match.contextBefore.map((c) => (
                    <div key={c.lineNumber} className="truncate">
                      {c.text}
                    </div>
                  ))}
                </div>
              )}

              <div className="truncate text-[var(--sat-text-primary)] font-mono text-[11px]">
                <HighlightedText text={match.text} query={query} />
              </div>

              {showMoreContext && match.contextAfter.length > 0 && (
                <div className="text-[10px] opacity-60 font-mono truncate">
                  {match.contextAfter.map((c) => (
                    <div key={c.lineNumber} className="truncate">
                      {c.text}
                    </div>
                  ))}
                </div>
              )}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
