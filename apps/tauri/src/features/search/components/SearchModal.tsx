import { Button } from "@workspace/ui/components/ui/button";
import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { PaletteShellFooter } from "@workspace/ui/components/palette-shell";
import { IconFileSearch, IconSearch, IconX } from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useRef, Suspense } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { commandInputClassName } from "@workspace/ui/components/ui/command";
import { cn } from "@workspace/ui/lib/utils";
import { leafRegistry, previewRegistry } from "@workspace/views";

import { useSearchStore } from "../store";
import { PreviewView } from "./PreviewView";
import { FileRow, MatchRow } from "./SearchResultRows";
import { LeafIcon } from "./LeafIcon";
import type { FileMatch, LineMatch, PreviewDeps } from "../types";

/** Centered placeholder for an empty pane. */
function EmptyPane({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="h-full flex flex-col items-center justify-center gap-2 px-6 text-center text-[var(--sat-text-muted)]">
      <div className="opacity-60">{icon}</div>
      <p className="text-[13px]">{text}</p>
    </div>
  );
}

interface SearchModalProps {
  /** Called with the matched file path and 1-based line when a result is opened. */
  onOpen: (
    path: string,
    lineOrOptions?: number | { line?: number; split?: boolean },
  ) => void;
  /** Reading-mode deps for the preview pane (ADR-022 full parity). */
  previewDeps: PreviewDeps;
}

export function SearchModal({ onOpen, previewDeps }: SearchModalProps) {
  const {
    isSearchOpen,
    closeSearch,
    searchQuery,
    setSearchQuery,
    runSearch,
    searchResults,
    searchTotalHits,
    isSearchLoading,
    searchError,
    searchSelectedIndex,
    searchSelectNext,
    searchSelectPrev,
    loadPreview,
    previewPath,
    previewText,
    isPreviewLoading,
    previewError,
    searchOptions,
    toggleSearchOption,
  } = useSearchStore();

  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Flatten into a windowed list model for virtualization (25k-vault safe).
  const { flatItems, matchIndexToFlatIndex } = useMemo(() => {
    const items: Array<
      | { type: "file"; file: FileMatch }
      | { type: "match"; file: FileMatch; match: LineMatch; gi: number }
    > = [];
    const indexMap: number[] = [];
    let gi = -1;
    for (const file of searchResults) {
      items.push({ type: "file", file });
      for (const m of file.matches) {
        gi += 1;
        indexMap[gi] = items.length;
        items.push({ type: "match", file, match: m, gi });
      }
    }
    return { flatItems: items, matchIndexToFlatIndex: indexMap };
  }, [searchResults]);

  const totalMatches = matchIndexToFlatIndex.length;
  const selectedFlatIndex = matchIndexToFlatIndex[searchSelectedIndex] ?? -1;
  const selectedItem = flatItems[selectedFlatIndex];
  const selectedMatch =
    selectedItem?.type === "match" ? selectedItem : undefined;

  const selectedLeafType = selectedMatch
    ? selectedMatch.file.leafKind && selectedMatch.file.leafKind !== "markdown"
      ? selectedMatch.file.leafKind
      : (leafRegistry.leafTypeForPath(selectedMatch.file.path) ??
        selectedMatch.file.leafKind ??
        "markdown")
    : "markdown";
  const customPreview = previewRegistry.get(selectedLeafType);

  const virtualizer = useVirtualizer({
    count: flatItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (flatItems[i].type === "file" ? 38 : 48),
    overscan: 12,
  });

  useEffect(() => {
    if (selectedFlatIndex >= 0) {
      virtualizer.scrollToIndex(selectedFlatIndex, { align: "auto" });
    }
  }, [searchSelectedIndex, selectedFlatIndex, virtualizer]);

  const previewDebounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(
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

  const showCount = searchQuery.trim().length > 0;

  useEffect(() => {
    if (isSearchOpen) {
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [isSearchOpen]);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const q = e.target.value;
      setSearchQuery(q);
      void runSearch(q);
    },
    [setSearchQuery, runSearch],
  );

  const openSelected = useCallback(
    (split = false) => {
      if (!selectedMatch) return;
      if (split) {
        onOpen(selectedMatch.file.path, {
          line: selectedMatch.match.lineNumber,
          split: true,
        });
      } else {
        onOpen(selectedMatch.file.path, selectedMatch.match.lineNumber);
      }
      closeSearch();
    },
    [selectedMatch, onOpen, closeSearch],
  );

  // Stable row handler — passed through to memoized rows so a selection
  // change doesn't re-create handler identity and defeat the memo.
  const openItem = useCallback(
    (path: string, line: number) => {
      onOpen(path, line);
      closeSearch();
    },
    [onOpen, closeSearch],
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        searchSelectNext();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        searchSelectPrev();
      } else if (e.key === "Escape") {
        // First press clears the query, second dismisses the modal.
        if (searchQuery !== "") {
          setSearchQuery("");
          void runSearch("");
        } else {
          closeSearch();
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        openSelected(e.ctrlKey || e.metaKey);
      } else if (e.key === "Tab") {
        // Cycle focus input → results list → back to input. The preview
        // pane is read-only (no focusable controls) so it is skipped.
        e.preventDefault();
        if (e.shiftKey) {
          inputRef.current?.focus();
        } else {
          scrollRef.current?.focus();
        }
      }
    },
    [
      searchSelectNext,
      searchSelectPrev,
      searchQuery,
      setSearchQuery,
      runSearch,
      closeSearch,
      openSelected,
    ],
  );

  return (
    <Dialog
      open={isSearchOpen}
      onOpenChange={(o: boolean) => {
        if (!o) closeSearch();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="sm:max-w-[min(92vw,960px)] w-full h-[84vh] p-0 gap-0 overflow-hidden grid grid-rows-[auto_minmax(0,1fr)_auto] bg-[var(--sat-surface-2)] ring-1 ring-[var(--sat-layout-border)]"
      >
        <div className="grid grid-cols-[minmax(0,42%)_minmax(0,1fr)] border-b border-[var(--sat-layout-border)]">
          <div className="flex items-center gap-2 px-4 py-3 border-r border-[var(--sat-layout-border)]">
            <IconSearch className="size-4 shrink-0 text-[var(--sat-text-muted)]" />
            <input
              ref={inputRef}
              value={searchQuery}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              role="combobox"
              aria-expanded={flatItems.length > 0}
              aria-controls="search-result-list"
              aria-activedescendant={
                selectedMatch
                  ? `search-result-${searchSelectedIndex}`
                  : undefined
              }
              aria-autocomplete="list"
              placeholder="Search in vault…"
              spellCheck={false}
              className={cn(
                commandInputClassName,
                "text-[12px] text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)]",
              )}
            />
            {searchQuery !== "" && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => {
                  setSearchQuery("");
                  void runSearch("");
                  inputRef.current?.focus();
                }}
                aria-label="Clear search query"
                className="h-6 w-6 shrink-0 text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"
              >
                <IconX className="size-3.5" />
              </Button>
            )}
            {showCount && (
              <span className="shrink-0 text-[10px] tabular-nums text-[var(--sat-text-muted)]">
                {totalMatches} shown · {searchTotalHits} files matched
              </span>
            )}
            <fieldset className="flex shrink-0 items-center gap-0.5 border-0 m-0 p-0" aria-label="Search options">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => toggleSearchOption("caseSensitive")}
                aria-label="Match case"
                aria-pressed={!!searchOptions.caseSensitive}
                title="Match case (Aa)"
                className={`h-6 w-6 text-[11px] font-semibold ${searchOptions.caseSensitive ? "bg-[var(--sat-surface-3)] text-[var(--sat-accent-primary)]" : "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"}`}
              >
                Aa
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => toggleSearchOption("wholeWord")}
                aria-label="Match whole word"
                aria-pressed={!!searchOptions.wholeWord}
                title="Match whole word"
                className={`h-6 w-6 text-[11px] font-semibold ${searchOptions.wholeWord ? "bg-[var(--sat-surface-3)] text-[var(--sat-accent-primary)]" : "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"}`}
              >
                W
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => toggleSearchOption("regex")}
                aria-label="Use regular expression"
                aria-pressed={!!searchOptions.regex}
                title="Use regular expression (.*)"
                className={`h-6 w-6 text-[11px] font-semibold ${searchOptions.regex ? "bg-[var(--sat-surface-3)] text-[var(--sat-accent-primary)]" : "text-[var(--sat-text-muted)] hover:text-[var(--sat-text-primary)]"}`}
              >
                .*
              </Button>
            </fieldset>
          </div>
          <div className="flex items-center justify-center gap-2 px-4 py-3 text-center">
            {selectedMatch && (
              <LeafIcon
                path={selectedMatch.file.path}
                leafKind={selectedMatch.file.leafKind}
                className="size-3.5 shrink-0 text-[var(--sat-text-muted)]"
              />
            )}
            <span className="truncate text-[12px] font-medium text-[var(--sat-text-primary)]">
              {selectedMatch ? selectedMatch.file.title : "Preview"}
            </span>
          </div>
        </div>

        {/* CONTENT: results (left) + preview (right) */}
        <div className="grid grid-cols-[minmax(0,42%)_minmax(0,1fr)] min-h-0">
          <div
            ref={scrollRef}
            id="search-result-list"
            tabIndex={0}
            // Virtualized result rows require an ARIA listbox container rather than native select.
            // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
            role="listbox"
            aria-label="Search results"
            className="overflow-y-auto min-h-0 border-r border-[var(--sat-layout-border)] basalt-slim-scroll focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]"
          >
            {searchError ? (
              <EmptyPane
                icon={<IconFileSearch className="size-8" />}
                text={searchError}
              />
            ) : flatItems.length === 0 ? (
              <EmptyPane
                icon={<IconFileSearch className="size-8" />}
                text={
                  isSearchLoading
                    ? "Searching…"
                    : searchQuery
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
                  const item = flatItems[vi.index];
                  if (item.type === "file") {
                    return (
                      <FileRow
                        key={`file-${item.file.path}`}
                        file={item.file}
                        top={vi.start}
                        query={searchQuery}
                      />
                    );
                  }
                  const { file, match, gi } = item;
                  return (
                    <MatchRow
                      key={`${file.path}:${match.lineNumber}`}
                      file={file}
                      match={match}
                      selected={gi === searchSelectedIndex}
                      top={vi.start}
                      optionId={`search-result-${gi}`}
                      onOpen={openItem}
                      query={searchQuery}
                    />
                  );
                })}
              </div>
            )}
          </div>

          <div className="overflow-y-auto min-h-0 relative basalt-slim-scroll" aria-live="polite">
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
                      query={searchQuery}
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

        <PaletteShellFooter />
      </DialogContent>
    </Dialog>
  );
}
