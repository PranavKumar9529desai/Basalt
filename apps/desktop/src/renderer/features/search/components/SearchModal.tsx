import { Icon } from "@workspace/ui/components/icons";
import { Button } from "@workspace/ui/components/ui/button";
import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { PromptHeaderHost } from "@workspace/ui/components/prompt";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  leafModeOrDefault,
  RunOnceScheduler,
  type LeafMode,
} from "@workspace/utils";
import { useSearch } from "../lib/useSearch";
import { FileRow, MatchRow } from "./SearchResultRows";
import { SearchOptionToggles } from "./SearchOptionToggles";
import { SearchEmptyPane } from "./SearchEmptyPane";
import { SearchPreviewPane } from "./SearchPreviewPane";
import { flattenMatchRows, type MatchRow as MatchRowData } from "../lib/resultRows";
import type {
  FileMatch,
  PreviewDeps,
  SearchAppLike,
  SearchOptions,
} from "../types";
import { useSearchFreshness } from "../lib/useSearchFreshness";


interface SearchModalProps {
  /** Called with the matched file path and target (1-based line, split intent). */
  onOpen: (path: string, target?: { line?: number; mode?: LeafMode }) => void;
  /** Reading-mode deps for the preview pane (ADR-022 full parity). */
  previewDeps: PreviewDeps;
  /** App hub slice; when supplied, typed batches refresh results/preview. */
  app?: SearchAppLike | null;
}

export function SearchModal({ onOpen, previewDeps, app }: SearchModalProps) {
  useSearchFreshness(app);
  const search = app?.search;
  const noop = useCallback(() => {}, []);
  const noopAsync = useCallback(async () => {}, []);
  const emptyMatches = useMemo<FileMatch[]>(() => [], []);
  const emptyOptions = useMemo<SearchOptions>(() => ({}), []);
  const isSearchOpen = useSearch(search, (s) => s.isSearchOpen, false);
  const searchQuery = useSearch(search, (s) => s.searchQuery, "");
  const closeSearch = useSearch(search, (s) => s.closeSearch, noop);
  const runSearch = useSearch(search, (s) => s.runSearch, noopAsync);
  const searchResults = useSearch(search, (s) => s.searchResults, emptyMatches);
  const isSearchLoading = useSearch(search, (s) => s.isSearchLoading, false);
  const searchError = useSearch(search, (s) => s.searchError, null);
  const searchSelectedIndex = useSearch(search, (s) => s.searchSelectedIndex, 0);
  const searchSelectNext = useSearch(search, (s) => s.searchSelectNext, noop);
  const searchSelectPrev = useSearch(search, (s) => s.searchSelectPrev, noop);
  const loadPreview = useSearch(search, (s) => s.loadPreview, noopAsync);
  const previewPath = useSearch(search, (s) => s.previewPath, null);
  const previewText = useSearch(search, (s) => s.previewText, null);
  const isPreviewLoading = useSearch(search, (s) => s.isPreviewLoading, false);
  const previewError = useSearch(search, (s) => s.previewError, null);
  const searchOptions = useSearch(search, (s) => s.searchOptions, emptyOptions);
  const toggleSearchOption = useSearch(search, (s) => s.toggleSearchOption, noop);

  const inputRef = useRef<HTMLInputElement>(null);
  const setInputElement = useCallback((element: HTMLInputElement | null) => {
    inputRef.current = element;
  }, []);
  const scrollRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [activeQuery, setActiveQuery] = useState("");

  // One row per unique (path, line); `gi` stays 1:1 with the store selection.
  const matchRows = useMemo(
    () => flattenMatchRows(searchResults),
    [searchResults],
  );
  const selectedMatch = matchRows[searchSelectedIndex];

  // Virtual list model: a file header before that file's match rows. File
  // identity is stated once per group, never on every hit.
  const listRows = useMemo(() => {
    const rows: Array<
      | { kind: "file"; key: string; file: FileMatch }
      | { kind: "match"; key: string; row: MatchRowData }
    > = [];
    let path: string | null = null;
    for (const row of matchRows) {
      if (row.file.path !== path) {
        path = row.file.path;
        rows.push({
          kind: "file",
          key: `file:${row.file.path}`,
          file: row.file,
        });
      }
      rows.push({
        kind: "match",
        key: `match:${row.file.path}:${row.match.lineNumber}`,
        row,
      });
    }
    return rows;
  }, [matchRows]);

  /** Row index of the selected hit — headers shift the visual position. */
  const selectedRowIndex = useMemo(
    () =>
      listRows.findIndex(
        (item) => item.kind === "match" && item.row.gi === searchSelectedIndex,
      ),
    [listRows, searchSelectedIndex],
  );

  const virtualizer = useVirtualizer({
    count: listRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (listRows[index]?.kind === "file" ? 34 : 34),
    overscan: 10,
  });

  useEffect(() => {
    if (selectedRowIndex >= 0 && selectedRowIndex < listRows.length) {
      virtualizer.scrollToIndex(selectedRowIndex, { align: "auto" });
    }
  }, [selectedRowIndex, listRows.length, virtualizer]);

  const pendingPreviewPathRef = useRef<string | null>(null);
  const loadPreviewRef = useRef(loadPreview);
  loadPreviewRef.current = loadPreview;
  const previewSchedulerRef = useRef<RunOnceScheduler | null>(null);
  // StrictMode re-runs effects: the unmount cleanup disposes the scheduler,
  // so the next mount builds a fresh one instead of scheduling on a disposed
  // instance (whose schedule is a silent no-op).
  const previewScheduler = (): RunOnceScheduler => {
    const existing = previewSchedulerRef.current;
    if (existing && !existing.isDisposed) return existing;
    const scheduler = new RunOnceScheduler(() => {
      const pending = pendingPreviewPathRef.current;
      if (pending) void loadPreviewRef.current(pending);
    }, 70);
    previewSchedulerRef.current = scheduler;
    return scheduler;
  };
  useEffect(() => () => previewSchedulerRef.current?.dispose(), []);

  useEffect(() => {
    const targetPath = selectedMatch?.file.path;
    if (!targetPath) return;

    if (previewPath === targetPath && previewText !== null) return;

    const isCached =
      search?.getState().previewCache[targetPath] !== undefined;
    if (isCached) {
      void loadPreview(targetPath);
      return;
    }

    pendingPreviewPathRef.current = targetPath;
    const scheduler = previewScheduler();
    scheduler.schedule();

    return () => {
      scheduler.cancel();
    };
  }, [selectedMatch?.file.path, previewPath, previewText, loadPreview, search]);

  useEffect(() => {
    if (!isSearchOpen) return;
    if (inputRef.current && inputRef.current.value !== searchQuery) {
      inputRef.current.value = searchQuery;
    }
    setActiveQuery(searchQuery);
  }, [isSearchOpen, searchQuery]);

  useEffect(() => {
    if (isSearchOpen) {
      setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
        }
      }, 0);
    }
  }, [isSearchOpen]);

  // Uncontrolled input event handler: zero React state re-renders while typing.
  // Dispatches immediately to Rust where atomic sequence counters handle cancellation.
  const applyQuery = useCallback(
    (q: string) => {
      setActiveQuery(q);
      search?.getState().setSearchQuery(q);
      void runSearch(q);
    },
    [runSearch, search],
  );

  const handleInput = useCallback(
    (e: Event) => {
      const target = e.target;
      applyQuery(target instanceof HTMLInputElement ? target.value : "");
    },
    [applyQuery],
  );

  const clearInput = useCallback(() => {
    const input = inputRef.current;
    if (input) {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return;
    }
    setActiveQuery("");
    search?.getState().setSearchQuery("");
    void runSearch("");
  }, [runSearch, search]);

  const handleClear = useCallback(() => {
    clearInput();
    inputRef.current?.focus();
  }, [clearInput]);

  const handleClose = useCallback(() => {
    closeSearch();
  }, [closeSearch]);

  const openSelected = useCallback(
    (mode: LeafMode = "current") => {
      if (!selectedMatch) return;
      onOpen(selectedMatch.file.path, {
        line: selectedMatch.match.lineNumber,
        mode,
      });
      closeSearch();
    },
    [selectedMatch, onOpen, closeSearch],
  );

  // Stable row handler passed to memoized rows
  const openItem = useCallback(
    (path: string, line: number) => {
      onOpen(path, { line });
      closeSearch();
    },
    [onOpen, closeSearch],
  );

  const handleSearchKeys = (
    e: ReactKeyboardEvent | KeyboardEvent,
    origin: 0 | 1 | 2,
  ) => {
    const native = "nativeEvent" in e ? e.nativeEvent : e;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      searchSelectNext();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      searchSelectPrev();
    } else if (e.key === "Escape") {
      if (inputRef.current && inputRef.current.value !== "") {
        clearInput();
      } else {
        closeSearch();
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      openSelected(leafModeOrDefault(native));
    } else if (e.key === "Tab") {
      e.preventDefault();
      const stops = [inputRef, scrollRef, previewRef];
      const next =
        (origin + (e.shiftKey ? stops.length - 1 : 1)) % stops.length;
      stops[next].current?.focus();
    }
  };

  const matchSummary = useMemo(() => {
    if (matchRows.length === 0) return null;
    const matchCount = matchRows.length;
    const noteCount = searchResults.length;
    return `${matchCount} ${matchCount === 1 ? "match" : "matches"} · ${noteCount} ${noteCount === 1 ? "note" : "notes"}`;
  }, [matchRows.length, searchResults.length]);

  return (
    <Dialog
      open={isSearchOpen}
      onOpenChange={(o: boolean) => {
        if (!o) closeSearch();
      }}
    >
      <DialogContent
        data-search-dialog=""
        showCloseButton={false}
        overlayClassName="backdrop-blur-[6px] bg-[var(--sat-overlay-scrim)]"
        className="sm:max-w-[min(92vw,1060px)] w-full h-[84vh] p-0 gap-0 overflow-hidden grid grid-rows-[auto_minmax(0,1fr)_auto] bg-[var(--sat-surface-1)] ring-1 ring-[var(--sat-layout-border)] shadow-2xl"
      >
        {/* Header: uncontrolled input + quiet match count, search options, and shared clear/close */}
        <div className="flex items-center border-b border-[var(--sat-layout-divider)] pr-3">
          <div className="min-w-0 flex-1">
            <PromptHeaderHost
              leadingIcon="search"
              onInputElement={setInputElement}
              onKeyDown={(e) => handleSearchKeys(e, 0)}
              placeholder="Search in vault…"
              isLoading={isSearchLoading}
              hasValue={activeQuery.length > 0}
              defaultValue={searchQuery}
              onInput={handleInput}
              onValueChange={applyQuery}
              inputProps={{
                spellCheck: false,
                "aria-expanded": matchRows.length > 0,
                "aria-controls": "search-result-list",
                "aria-activedescendant": selectedMatch
                  ? `search-result-${searchSelectedIndex}`
                  : undefined,
                "aria-autocomplete": "list",
              }}
            />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {matchSummary && (
              <span className="sat-type-micro font-mono tabular-nums text-[var(--sat-text-muted)] select-none">
                {matchSummary}
              </span>
            )}
            <SearchOptionToggles
              searchOptions={searchOptions}
              toggleSearchOption={toggleSearchOption}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={activeQuery.length > 0 ? "Clear search" : "Close"}
              className="h-7 w-7 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
              onClick={activeQuery.length > 0 ? handleClear : handleClose}
            >
              <Icon name="x" size={14} />
            </Button>
          </div>
        </div>

        {/* CONTENT: results (left) + preview (right) */}
        <div className="grid grid-cols-[minmax(0,440px)_minmax(0,1fr)] min-h-0">
          <div
            ref={scrollRef}
            id="search-result-list"
            tabIndex={0}
            // Virtualized result rows require an ARIA listbox container rather than native select.
            // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized rows need a listbox container; no native equivalent scales
            role="listbox"
            aria-label="Search results"
            onKeyDown={(e) => handleSearchKeys(e, 1)}
            className="overflow-y-auto min-h-0 border-r border-[var(--sat-layout-divider)] basalt-slim-scroll focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]"
          >
            {searchError ? (
              <SearchEmptyPane
                icon={<Icon name="file-search" className="size-8" />}
                text={searchError}
              />
            ) : listRows.length === 0 ? (
              <SearchEmptyPane
                icon={<Icon name="file-search" className="size-8" />}
                text={
                  isSearchLoading
                    ? "Searching…"
                    : inputRef.current?.value
                      ? "No results found"
                      : "Search your vault"
                }
              />
            ) : (
              <div
                style={{
                  height: virtualizer.getTotalSize(),
                  position: "relative",
                  width: "100%",
                }}
              >
                {virtualizer.getVirtualItems().map((vi) => {
                  const item = listRows[vi.index];
                  if (!item) return null;
                  if (item.kind === "file") {
                    return (
                      <FileRow
                        key={item.key}
                        file={item.file}
                        top={vi.start}
                        index={vi.index}
                        isFirst={vi.index === 0}
                        measureRef={virtualizer.measureElement}
                      />
                    );
                  }
                  return (
                    <MatchRow
                      key={item.key}
                      file={item.row.file}
                      match={item.row.match}
                      selected={item.row.gi === searchSelectedIndex}
                      top={vi.start}
                      index={vi.index}
                      measureRef={virtualizer.measureElement}
                      optionId={`search-result-${item.row.gi}`}
                      query={activeQuery}
                      onOpen={openItem}
                    />
                  );
                })}
              </div>
            )}
          </div>

          {/* PREVIEW COLUMN */}
          <SearchPreviewPane
            previewRef={previewRef}
            selectedMatch={selectedMatch}
            query={inputRef.current?.value ?? activeQuery}
            previewPath={previewPath}
            previewText={previewText}
            isPreviewLoading={isPreviewLoading}
            previewError={previewError}
            previewDeps={previewDeps}
            onKeyDown={(e) => handleSearchKeys(e, 2)}
          />
        </div>

        {/* FOOTER: Keycap strip on the same unified overlay surface */}
        <div className="h-9 px-5 flex items-center justify-between sat-type-label text-[var(--sat-text-muted)] select-none">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="font-mono sat-type-micro bg-[var(--sat-surface-3)] px-1 py-0.5 rounded border border-[var(--sat-layout-border)] text-[var(--sat-text-secondary)]">
                ↑
              </span>
              <span className="font-mono sat-type-micro bg-[var(--sat-surface-3)] px-1 py-0.5 rounded border border-[var(--sat-layout-border)] text-[var(--sat-text-secondary)]">
                ↓
              </span>
              <span>navigate</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="font-mono sat-type-micro bg-[var(--sat-surface-3)] px-1.5 py-0.5 rounded border border-[var(--sat-layout-border)] text-[var(--sat-text-secondary)]">
                ↵
              </span>
              <span>open</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="font-mono sat-type-micro bg-[var(--sat-surface-3)] px-1.5 py-0.5 rounded border border-[var(--sat-layout-border)] text-[var(--sat-text-secondary)]">
                ⌘↵
              </span>
              <span>open split</span>
            </span>
          </div>
          <span className="flex items-center gap-1.5">
            <span className="font-mono sat-type-micro bg-[var(--sat-surface-3)] px-1.5 py-0.5 rounded border border-[var(--sat-layout-border)] text-[var(--sat-text-secondary)]">
              Esc
            </span>
            <span>{activeQuery.length > 0 ? "clear" : "close"}</span>
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
