import { Button } from "@workspace/ui/components/ui/button";
import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { PaletteShellHeader } from "@workspace/ui/components/palette-shell";
import { basename } from "@workspace/ui";
import { IconFileSearch, IconSearch } from "@tabler/icons-react";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { previewRegistry, viewRegistry } from "@workspace/views";

import { useSearchStore } from "../store";
import { PreviewView } from "./PreviewView";
import { FileRow, MatchRow } from "./SearchResultRows";
import { LeafIcon } from "./LeafIcon";
import { flattenMatchRows, type MatchRow as MatchRowData } from "../lib/resultRows";
import type {
  FileMatch,
  PreviewDeps,
} from "../types";

/** Centered placeholder for an empty pane. */
function EmptyPane({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-2 px-6 text-center text-[var(--sat-text-muted)]">
      <div className="opacity-60">{icon}</div>
      <p className="sat-type-body">{text}</p>
    </div>
  );
}

interface SearchScopeDefinition {
  prefix: string;
  singular: string;
  plural: string;
}

const SEARCH_SCOPES: readonly SearchScopeDefinition[] = [
  { prefix: ":d", singular: "drawing", plural: "drawings" },
  { prefix: ":c", singular: "canvas", plural: "canvases" },
  { prefix: ":b", singular: "board", plural: "boards" },
  { prefix: ":t", singular: "task", plural: "tasks" },
  { prefix: ":k", singular: "calendar", plural: "calendars" },
  { prefix: ":m", singular: "note", plural: "notes" },
] as const;

function resolveScope(query: string): SearchScopeDefinition | undefined {
  const trimmed = query.trimStart();
  return SEARCH_SCOPES.find((s) => trimmed.startsWith(s.prefix));
}

interface SearchModalProps {
  /** Called with the matched file path and target (1-based line, split intent). */
  onOpen: (path: string, target?: { line?: number; split?: boolean }) => void;
  /** Reading-mode deps for the preview pane (ADR-022 full parity). */
  previewDeps: PreviewDeps;
}

export function SearchModal({ onOpen, previewDeps }: SearchModalProps) {
  const isSearchOpen = useSearchStore((s) => s.isSearchOpen);
  const closeSearch = useSearchStore((s) => s.closeSearch);
  const runSearch = useSearchStore((s) => s.runSearch);
  const searchResults = useSearchStore((s) => s.searchResults);
  const searchTotalHits = useSearchStore((s) => s.searchTotalHits);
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
  // identity and type are stated once per group, never on every hit.
  const listRows = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of matchRows) {
      counts.set(row.file.path, (counts.get(row.file.path) ?? 0) + 1);
    }
    const rows: Array<
      | { kind: "file"; key: string; file: FileMatch; matches: number }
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
          matches: counts.get(row.file.path) ?? 0,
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

  const selectedViewType = selectedMatch
    ? selectedMatch.file.leafKind && selectedMatch.file.leafKind !== "markdown"
      ? selectedMatch.file.leafKind
      : (viewRegistry.viewTypeForPath(selectedMatch.file.path) ??
        selectedMatch.file.leafKind ??
        "markdown")
    : "markdown";
  const customPreview = previewRegistry.get(selectedViewType);

  const virtualizer = useVirtualizer({
    count: listRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (listRows[index]?.kind === "file" ? 34 : 52),
    overscan: 10,
  });

  useEffect(() => {
    if (selectedRowIndex >= 0 && selectedRowIndex < listRows.length) {
      virtualizer.scrollToIndex(selectedRowIndex, { align: "auto" });
    }
  }, [selectedRowIndex, listRows.length, virtualizer]);

  const previewDebounceRef = useRef<number | NodeJS.Timeout | undefined>(
    undefined,
  );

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

    clearTimeout(previewDebounceRef.current);
    previewDebounceRef.current = setTimeout(() => {
      void loadPreview(targetPath);
    }, 70);

    return () => {
      clearTimeout(previewDebounceRef.current);
    };
  }, [selectedMatch?.file.path, previewPath, previewText, loadPreview]);

  useEffect(() => {
    if (isSearchOpen) {
      setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          const currentQuery = useSearchStore.getState().searchQuery;
          if (inputRef.current.value !== currentQuery) {
            inputRef.current.value = currentQuery;
          }
          setActiveQuery(currentQuery);
        }
      }, 0);
    }
  }, [isSearchOpen]);

  // Uncontrolled input event handler: zero React state re-renders while typing.
  // Dispatches immediately to Rust where atomic sequence counters handle cancellation.
  const handleInput = useCallback(
    (e: React.FormEvent<HTMLInputElement>) => {
      const q = e.currentTarget.value;
      setActiveQuery(q);
      useSearchStore.getState().setSearchQuery(q);
      void runSearch(q);
    },
    [runSearch],
  );

  const openSelected = useCallback(
    (split = false) => {
      if (!selectedMatch) return;
      onOpen(selectedMatch.file.path, {
        line: selectedMatch.match.lineNumber,
        split,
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

  const handleSearchKeys = (e: React.KeyboardEvent, origin: 0 | 1 | 2) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      searchSelectNext();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      searchSelectPrev();
    } else if (e.key === "Escape") {
      if (inputRef.current && inputRef.current.value !== "") {
        inputRef.current.value = "";
        setActiveQuery("");
        useSearchStore.getState().setSearchQuery("");
        void runSearch("");
      } else {
        closeSearch();
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      openSelected(e.ctrlKey || e.metaKey);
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
        {/* Same field chrome as every other palette: shared spacing, border
            and type scale. Uncontrolled input — typing costs zero re-renders. */}
        <PaletteShellHeader
          inputRef={inputRef}
          onKeyDown={(e) => handleSearchKeys(e, 0)}
          placeholder="Search in vault…"
          leadingIcon={<IconSearch className="size-4" />}
          isLoading={isSearchLoading}
          trailing={
            searchTotalHits > 0 ? (
              <span className="shrink-0 pr-3 sat-type-label tabular-nums text-[var(--sat-text-muted)]">
                {searchTotalHits}{" "}
                {(() => {
                  const scope = resolveScope(activeQuery);
                  return scope
                    ? searchTotalHits === 1
                      ? scope.singular
                      : scope.plural
                    : searchTotalHits === 1
                      ? "note"
                      : "notes";
                })()}{" "}
                matched
              </span>
            ) : null
          }
          inputProps={{
            defaultValue: useSearchStore.getState().searchQuery,
            onInput: handleInput,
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
              <EmptyPane
                icon={<IconFileSearch className="size-8" />}
                text={searchError}
              />
            ) : listRows.length === 0 ? (
              <EmptyPane
                icon={<IconFileSearch className="size-8" />}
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
                        matches={item.matches}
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
            <div className="flex items-center justify-between px-6 py-3 border-b border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]">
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
              {selectedMatch && (
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => openSelected(false)}
                    className="h-6 px-2 sat-type-label text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)] border border-[var(--sat-layout-border)]"
                  >
                    Open ↵
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => openSelected(true)}
                    className="h-6 px-2 sat-type-label text-[var(--sat-text-secondary)] hover:text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-2)] border border-[var(--sat-layout-border)]"
                  >
                    Split ⌘↵
                  </Button>
                </div>
              )}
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
              className="overflow-y-auto flex-1 min-h-0 relative basalt-slim-scroll focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]"
            >
              {previewError ? (
                <EmptyPane
                  icon={<IconFileSearch className="size-8" />}
                  text={previewError}
                />
              ) : !selectedMatch ? (
                <EmptyPane
                  icon={<IconFileSearch className="size-8" />}
                  text="Select a match to preview"
                />
              ) : isPreviewLoading ||
                previewPath !== selectedMatch.file.path ||
                previewText === null ? (
                <EmptyPane
                  icon={<IconFileSearch className="size-8" />}
                  text="Loading preview…"
                />
              ) : (
                <div className="h-full w-full">
                  {customPreview ? (
                    <Suspense
                      fallback={
                        <EmptyPane
                          icon={<IconFileSearch className="size-8" />}
                          text="Rendering preview…"
                        />
                      }
                    >
                      <customPreview.component
                        key={selectedMatch.file.path}
                        path={selectedMatch.file.path}
                        query={inputRef.current?.value ?? ""}
                        matchLine={selectedMatch.match.lineNumber}
                        matchText={selectedMatch.match.text}
                        rawContent={previewText}
                      />
                    </Suspense>
                  ) : (
                    <PreviewView
                      text={previewText}
                      path={selectedMatch.file.path}
                      matchLine={selectedMatch.match.lineNumber}
                      highlights={selectedMatch.match.highlights}
                      deps={previewDeps}
                    />
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* FOOTER: Only the essential keybindings */}
        <div className="h-9 px-5 border-t border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] flex items-center justify-between sat-type-label text-[var(--sat-text-muted)] select-none">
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
