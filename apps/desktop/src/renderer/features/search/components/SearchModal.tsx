import { Icon } from "@workspace/ui/components/icons";
import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { PromptHeaderHost } from "@workspace/ui/components/prompt";
import { basename } from "@workspace/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { DocumentPreview } from "@workspace/views";
import {
  leafModeOrDefault,
  RunOnceScheduler,
  type LeafMode,
} from "@workspace/utils";
import { useSearchStore } from "../store";
import { PreviewView } from "./PreviewView";
import { FileRow, MatchRow } from "./SearchResultRows";
import { LeafIcon } from "./LeafIcon";
import { SearchEmptyPane } from "./SearchEmptyPane";
import { flattenMatchRows, type MatchRow as MatchRowData } from "../lib/resultRows";
import type {
  FileMatch,
  PreviewDeps,
  SearchAppLike,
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
  const isSearchOpen = useSearchStore((s) => s.isSearchOpen);
  const searchQuery = useSearchStore((s) => s.searchQuery);
  const closeSearch = useSearchStore((s) => s.closeSearch);
  const runSearch = useSearchStore((s) => s.runSearch);
  const searchResults = useSearchStore((s) => s.searchResults);
  const isSearchLoading = useSearchStore((s) => s.isSearchLoading);
  const searchError = useSearchStore((s) => s.searchError);
  const searchSelectedIndex = useSearchStore((s) => s.searchSelectedIndex);
  const searchSelectNext = useSearchStore((s) => s.searchSelectNext);
  const searchSelectPrev = useSearchStore((s) => s.searchSelectPrev);
  const loadPreview = useSearchStore((s) => s.loadPreview);
  const previewPath = useSearchStore((s) => s.previewPath);
  const previewText = useSearchStore((s) => s.previewText);
  const isPreviewLoading = useSearchStore((s) => s.isPreviewLoading);
  const previewError = useSearchStore((s) => s.previewError);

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
      useSearchStore.getState().previewCache[targetPath] !== undefined;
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
  }, [selectedMatch?.file.path, previewPath, previewText, loadPreview]);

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
      useSearchStore.getState().setSearchQuery(q);
      void runSearch(q);
    },
    [runSearch],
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
    useSearchStore.getState().setSearchQuery("");
    void runSearch("");
  }, [runSearch]);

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
        className="sm:max-w-[min(92vw,980px)] w-full h-[84vh] p-0 gap-0 overflow-hidden grid grid-rows-[auto_minmax(0,1fr)_auto] bg-[var(--sat-surface-1)] ring-1 ring-[var(--sat-layout-border)] shadow-2xl"
      >
        {/* Same field chrome as every other palette. Uncontrolled input —
            typing costs zero re-renders. */}
        <PromptHeaderHost
          onInputElement={setInputElement}
          onKeyDown={(e) => handleSearchKeys(e, 0)}
          placeholder="Search in vault…"
          isLoading={isSearchLoading}
          hasValue={activeQuery.length > 0}
          defaultValue={useSearchStore.getState().searchQuery}
          onInput={handleInput}
          onValueChange={applyQuery}
          onClear={handleClear}
          onClose={handleClose}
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

        {/* CONTENT: results (left) + preview (right) */}
        <div className="grid grid-cols-[minmax(0,430px)_minmax(0,1fr)] min-h-0">
          <div
            ref={scrollRef}
            id="search-result-list"
            tabIndex={0}
            // Virtualized result rows require an ARIA listbox container rather than native select.
            // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized rows need a listbox container; no native equivalent scales
            role="listbox"
            aria-label="Search results"
            onKeyDown={(e) => handleSearchKeys(e, 1)}
            className="overflow-y-auto min-h-0 border-r border-[var(--sat-layout-border)] basalt-slim-scroll focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]"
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
          <div className="flex flex-col min-h-0 bg-[var(--sat-surface-1)]">
            {/* One header per pane: the file's identity, stated once. */}
            <div className="flex items-center justify-between px-6 py-3 bg-[var(--sat-surface-1)]">
              <div className="flex items-center gap-1.5 sat-type-compact text-[var(--sat-text-muted)] truncate min-w-0">
                {selectedMatch && (
                  <LeafIcon
                    path={selectedMatch.file.path}
                    leafKind={selectedMatch.file.leafKind}
                    className="size-3.5 shrink-0 text-[var(--sat-text-muted)]"
                  />
                )}
                <span className="truncate">
                  {selectedMatch
                    ? basename(selectedMatch.file.path)
                    : "Preview"}
                </span>
              </div>
            </div>

            {/* Preview Document View */}
            {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- Keyboard-driven preview pane is a Tab stop */}
            <div
              ref={previewRef}
              // Preview is a Tab stop so the keyboard cycle covers all three panes.
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the preview pane is part of the three-pane Tab cycle by design
              tabIndex={0}
              aria-live="polite"
              aria-label="Search preview"
              onKeyDown={(e) => handleSearchKeys(e, 2)}
              className="overflow-hidden flex-1 min-h-0 relative focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]"
            >
              {previewError ? (
                <SearchEmptyPane
                  icon={<Icon name="file-search" className="size-8" />}
                  text={previewError}
                />
              ) : !selectedMatch ? (
                <SearchEmptyPane
                  icon={<Icon name="file-search" className="size-8" />}
                  text="Select a match to preview"
                />
              ) : isPreviewLoading ||
                previewPath !== selectedMatch.file.path ||
                previewText === null ? (
                <SearchEmptyPane
                  icon={<Icon name="file-search" className="size-8" />}
                  text="Loading preview…"
                />
              ) : (
                <div className="absolute inset-0">
                  <DocumentPreview
                    path={selectedMatch.file.path}
                    variant="full"
                    leafKind={selectedMatch.file.leafKind}
                    rawContent={previewText}
                    focus={{
                      query: inputRef.current?.value ?? "",
                      matchLine: selectedMatch.match.lineNumber,
                      matchText: selectedMatch.match.text,
                    }}
                    renderMarkdown={() => (
                      <PreviewView
                        text={previewText}
                        path={selectedMatch.file.path}
                        matchLine={selectedMatch.match.lineNumber}
                        highlights={selectedMatch.match.highlights}
                        deps={previewDeps}
                      />
                    )}
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        {/* FOOTER: Only the essential keybindings */}
        <div className="h-9 px-5 bg-[var(--sat-surface-1)] flex items-center justify-between sat-type-label text-[var(--sat-text-muted)] select-none">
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
