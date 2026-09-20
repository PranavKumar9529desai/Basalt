import { Dialog, DialogContent } from "@workspace/ui/components/ui/dialog";
import { PaletteShellFooter } from "@workspace/ui/components/palette-shell";
import { IconFileSearch, IconSearch } from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { commandInputClassName } from "@workspace/ui/components/ui/command";
import { cn } from "@workspace/ui/lib/utils";

import { useSearchStore } from "../store";
import { PreviewView } from "./PreviewView";
import { FileRow, MatchRow } from "./SearchResultRows";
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
  onOpen: (path: string, line?: number) => void;
  /** Reading-mode deps for the preview pane (ADR-029 full parity). */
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
  } = useSearchStore();

  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const scrollRef = useRef<HTMLDivElement>(null);

  // Flatten file groups into the ordered match list used for navigation/preview.
  const flatMatches = useMemo(
    () =>
      searchResults.flatMap((f: FileMatch) =>
        f.matches.map((m: LineMatch) => ({
          ...m,
          path: f.path,
          title: f.title,
        })),
      ),
    [searchResults],
  );

  const selected = flatMatches[searchSelectedIndex];
  const selectedFile = selected
    ? searchResults.find((f) => f.path === selected.path)
    : undefined;
  const totalMatches = flatMatches.length;
  // Flatten into a windowed list model for virtualization (25k-vault safe).
  const { flatItems, giToFlatIndex } = useMemo(() => {
    const items: Array<
      | { type: "file"; file: FileMatch }
      | { type: "match"; file: FileMatch; match: LineMatch; gi: number }
    > = [];
    const giMap: number[] = [];
    let gi = -1;
    for (const file of searchResults) {
      items.push({ type: "file", file });
      for (const m of file.matches) {
        gi += 1;
        giMap[gi] = items.length;
        items.push({ type: "match", file, match: m, gi });
      }
    }
    return { flatItems: items, giToFlatIndex: giMap };
  }, [searchResults]);

  const selectedFlatIndex = giToFlatIndex[searchSelectedIndex] ?? -1;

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

  useEffect(() => {
    if (selected?.path) void loadPreview(selected.path);
  }, [selected?.path, loadPreview]);

  const showCount = searchQuery.trim().length > 0;

  useEffect(() => {
    if (isSearchOpen) {
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [isSearchOpen]);

  useEffect(() => {
    return () => {
      clearTimeout(debounceRef.current);
    };
  }, []);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const q = e.target.value;
      setSearchQuery(q);
      clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => runSearch(q), 200);
    },
    [setSearchQuery, runSearch],
  );

  const openSelected = useCallback(() => {
    if (!selected) return;
    onOpen(selected.path, selected.lineNumber);
    closeSearch();
  }, [selected, onOpen, closeSearch]);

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
        closeSearch();
      } else if (e.key === "Enter") {
        e.preventDefault();
        openSelected();
      }
    },
    [searchSelectNext, searchSelectPrev, closeSearch, openSelected],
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
                selected ? `search-result-${searchSelectedIndex}` : undefined
              }
              aria-autocomplete="list"
              placeholder="Search in vault…"
              spellCheck={false}
              className={cn(
                commandInputClassName,
                "text-[12px] text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)]",
              )}
            />
            {showCount && (
              <span className="shrink-0 text-[10px] tabular-nums text-[var(--sat-text-muted)]">
                {totalMatches} shown · {searchTotalHits} files matched
              </span>
            )}
          </div>
          <div className="flex items-center justify-center px-4 py-3 text-center">
            <span className="truncate text-[12px] font-medium text-[var(--sat-text-primary)]">
              {selected ? selected.title : "Preview"}
            </span>
          </div>
        </div>

        {/* CONTENT: results (left) + preview (right) */}
        <div className="grid grid-cols-[minmax(0,42%)_minmax(0,1fr)] min-h-0">
          <div
            ref={scrollRef}
            id="search-result-list"
            // Virtualized result rows require an ARIA listbox container rather than native select.
            // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
            role="listbox"
            aria-label="Search results"
            className="overflow-y-auto min-h-0 border-r border-[var(--sat-layout-border)]"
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

          <div className="overflow-y-auto min-h-0 relative" aria-live="polite">
            {selectedFile && previewText !== null && (
              <div
                className={
                  previewPath === selectedFile.path ? "h-full w-full" : "hidden"
                }
              >
                <PreviewView
                  text={previewText}
                  path={previewPath ?? selectedFile.path}
                  matchLine={selected.lineNumber}
                  highlights={selected.highlights}
                  deps={previewDeps}
                />
              </div>
            )}
            {selectedFile &&
              previewPath !== selectedFile.path &&
              isPreviewLoading && (
                <EmptyPane
                  icon={<IconFileSearch className="size-8" />}
                  text="Loading preview…"
                />
              )}
            {previewError && (
              <EmptyPane
                icon={<IconFileSearch className="size-8" />}
                text={previewError}
              />
            )}
            {!selectedFile && !isPreviewLoading && !previewError && (
              <EmptyPane
                icon={<IconFileSearch className="size-8" />}
                text="Select a match to preview"
              />
            )}
          </div>
        </div>

        <PaletteShellFooter />
      </DialogContent>
    </Dialog>
  );
}
