import {
  HighlightedText,
  PaletteCloseButton,
  PaletteShell,
  PaletteShellFooter,
  PaletteShellHeader,
} from "@workspace/ui/components/palette-shell";
import { Button } from "@workspace/ui/components/ui/button";
import {
  IconArrowDown,
  IconArrowUp,
  IconCornerDownLeft,
  IconFilePlus,
} from "@tabler/icons-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { label, segmentsOf, stemOf } from "@workspace/ui";
import { useSearchStore } from "../store";
import type { FileResult } from "../types";
import { LeafIcon } from "./LeafIcon";

export interface QuickSwitcherOpenOptions {
  split?: boolean;
}

const ResultRow = memo(function ResultRow({
  result,
  isSelected,
  onSelect,
  optionId,
  query,
  leafKind,
}: {
  result: FileResult;
  isSelected: boolean;
  onSelect: (path: string, options?: QuickSwitcherOpenOptions) => void;
  optionId: string;
  query: string;
  leafKind?: string | null;
}) {
  const parts = segmentsOf(result.path);
  parts.pop();
  const dir = parts.join("/");
  const displayName = stemOf(result.path);

  return (
    <Button
      id={optionId}
      // Virtualized rows cannot use native <option> elements.
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="option"
      aria-selected={isSelected}
      variant="ghost"
      tabIndex={-1}
      className={[
        "w-full justify-start gap-2.5 px-3 py-2 h-auto rounded-md group transition-colors",
        isSelected
          ? "bg-accent text-accent-foreground *:[svg]:text-accent-foreground"
          : "hover:bg-accent/40",
      ].join(" ")}
      onClick={(e) => {
        const isSplit = e.metaKey || e.ctrlKey;
        onSelect(result.path, { split: isSplit });
      }}
    >
      <LeafIcon
        path={result.path}
        leafKind={leafKind}
        className={[
          "size-4 shrink-0 transition-colors",
          isSelected
            ? "text-accent-foreground"
            : "text-[var(--sat-text-muted)] group-hover:text-foreground",
        ].join(" ")}
      />
      <span className="text-sm font-medium text-foreground truncate">
        <HighlightedText
          text={displayName}
          query={query}
          indices={
            result.indices && result.indices.length > 0
              ? result.indices
              : undefined
          }
        />
      </span>
      {dir && (
        <span
          className="text-xs text-muted-foreground/80 truncate ml-auto shrink-0 max-w-[38%]"
          title={dir}
        >
          {dir}
        </span>
      )}
      {isSelected && (
        <span className="flex items-center gap-1.5 ml-2 text-[10px] text-muted-foreground shrink-0 font-medium select-none">
          <span className="flex items-center px-1 py-0.5 rounded bg-muted/40 border border-border/40 text-[9px] font-mono leading-none">
            ↵
          </span>
          <span className="flex items-center px-1 py-0.5 rounded bg-muted/40 border border-border/40 text-[9px] font-mono leading-none">
            ⌘↵
          </span>
        </span>
      )}
    </Button>
  );
});

/**
 * "Create new note: <query>" row (Obsidian quick-switcher parity). Rendered
 * as the last option whenever the query names no existing file, so Enter
 * creates the typed note instead of merely opening one.
 */
const CreateNoteRow = memo(function CreateNoteRow({
  query,
  isSelected,
  onClick,
  optionId,
  disabled,
}: {
  query: string;
  isSelected: boolean;
  onClick: () => void;
  optionId: string;
  disabled?: boolean;
}) {
  return (
    <Button
      id={optionId}
      // Custom role on a Button — not a native <option>.
      // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="option"
      aria-selected={isSelected}
      variant="ghost"
      tabIndex={-1}
      disabled={disabled}
      className={[
        "w-full justify-start gap-2.5 px-3 py-2 h-auto rounded-md",
        isSelected
          ? "bg-accent text-accent-foreground *:[svg]:text-accent-foreground"
          : "hover:bg-accent/40",
      ].join(" ")}
      onClick={onClick}
    >
      <IconFilePlus
        size={16}
        stroke={1.5}
        className="shrink-0 text-[var(--sat-accent-primary)]"
      />
      <span className="text-sm font-medium truncate">
        Create new note: <HighlightedText text={query} query={query} />
      </span>
      {isSelected && (
        <span className="ml-auto text-[10px] text-muted-foreground shrink-0 font-medium select-none">
          <span className="flex items-center px-1 py-0.5 rounded bg-muted/40 border border-border/40 text-[9px] font-mono leading-none">
            ↵
          </span>
        </span>
      )}
    </Button>
  );
});

export interface QuickSwitcherProps {
  /** Called when the user confirms a result. Receives the absolute file path and optional split intent. */
  onOpen: (path: string, options?: QuickSwitcherOpenOptions) => void;
  /** Called when the user confirms the "Create new note: <query>" row.
   *  Resolves to whether the note was created; the switcher closes on success. */
  onCreate?: (name: string) => boolean | Promise<boolean>;
  /** Optional lookup map for cached leafKind per path */
  leafKindMap?: Record<string, string | null | undefined>;
  /** Optional recent paths (MRU) from tabs/history to prioritize on empty query */
  recentPaths?: string[];
  /** Optional lazy getter for recent paths (MRU), invoked once on switcher open */
  getRecentPaths?: () => string[];
}

export function QuickSwitcher({
  onOpen,
  onCreate,
  leafKindMap,
  recentPaths,
  getRecentPaths,
}: QuickSwitcherProps) {
  const {
    isSwitcherOpen,
    closeSwitcher,
    switcherQuery,
    setSwitcherQuery,
    runSwitcher,
    switcherResults,
    switcherSelectedIndex,
    switcherSelectNext,
    switcherSelectPrev,
    isSwitcherLoading,
    switcherError,
    switcherCanCreate,
  } = useSearchStore();

  const parentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [loadedRecentPaths, setLoadedRecentPaths] = useState<string[]>(
    recentPaths ?? [],
  );

  useEffect(() => {
    if (isSwitcherOpen) {
      if (getRecentPaths) {
        setLoadedRecentPaths(getRecentPaths());
      } else if (recentPaths) {
        setLoadedRecentPaths(recentPaths);
      }
    }
  }, [isSwitcherOpen, getRecentPaths, recentPaths]);

  // MRU: Prioritize recent files at the top when the query is empty.
  const displayResults = useMemo(() => {
    if (
      switcherQuery.trim() ||
      !loadedRecentPaths ||
      loadedRecentPaths.length === 0
    ) {
      return switcherResults;
    }

    const recentSet = new Set(loadedRecentPaths);
    const recentItems: FileResult[] = [];
    const otherItems: FileResult[] = [];

    const resultMap = new Map<string, FileResult>();
    for (const r of switcherResults) {
      resultMap.set(r.path, r);
    }

    for (const p of loadedRecentPaths) {
      const existing = resultMap.get(p);
      if (existing) {
        recentItems.push(existing);
      } else {
        recentItems.push({
          path: p,
          title: label(p),
          score: 0,
          indices: [],
        });
      }
    }

    for (const r of switcherResults) {
      if (!recentSet.has(r.path)) {
        otherItems.push(r);
      }
    }

    return [...recentItems, ...otherItems];
  }, [switcherQuery, loadedRecentPaths, switcherResults]);

  const rowVirtualizer = useVirtualizer({
    count: displayResults.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 40,
    overscan: 10,
    paddingStart: 4,
    paddingEnd: 4,
    initialRect: { width: 600, height: 320 },
  });

  // Focus input when modal opens.
  useEffect(() => {
    if (isSwitcherOpen) {
      const timer = setTimeout(() => inputRef.current?.focus(), 0);
      return () => clearTimeout(timer);
    }
  }, [isSwitcherOpen]);

  useEffect(() => () => clearTimeout(debounceRef.current), []);

  // Keep the selected row visible without stealing focus from the input.
  useEffect(() => {
    rowVirtualizer.scrollToIndex(switcherSelectedIndex, { align: "auto" });
  }, [switcherSelectedIndex, rowVirtualizer]);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const q = e.target.value;
      setSwitcherQuery(q);
      clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => void runSwitcher(q), 180);
    },
    [setSwitcherQuery, runSwitcher],
  );
  const handleCreate = useCallback(async () => {
    if (isCreating) return;
    setCreateError(null);
    setIsCreating(true);
    try {
      const ok = await onCreate?.(switcherQuery.trim());
      if (ok) closeSwitcher();
      else setCreateError("Could not create note");
    } finally {
      setIsCreating(false);
    }
  }, [onCreate, switcherQuery, closeSwitcher, isCreating]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        switcherSelectNext();
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        switcherSelectPrev();
      }
      if (e.key === "Escape") {
        closeSwitcher();
      }
      if (e.key === "Enter") {
        if (
          onCreate &&
          switcherCanCreate &&
          switcherSelectedIndex === displayResults.length
        ) {
          e.preventDefault();
          void handleCreate();
          return;
        }
        const result = displayResults[switcherSelectedIndex];
        if (result) {
          e.preventDefault();
          const isSplit = e.metaKey || e.ctrlKey;
          onOpen(result.path, { split: isSplit });
          closeSwitcher();
        }
      }
    },
    [
      switcherSelectNext,
      switcherSelectPrev,
      closeSwitcher,
      displayResults,
      switcherSelectedIndex,
      onOpen,
      onCreate,
      switcherCanCreate,
      handleCreate,
    ],
  );

  const handleSelectRow = useCallback(
    (path: string, options?: QuickSwitcherOpenOptions) => {
      onOpen(path, options);
      closeSwitcher();
    },
    [onOpen, closeSwitcher],
  );

  return (
    <PaletteShell
      open={isSwitcherOpen}
      onOpenChange={(o: boolean) => {
        if (!o) closeSwitcher();
      }}
      maxWidth="sm:max-w-[650px]"
    >
      <PaletteShellHeader
        inputRef={inputRef}
        value={switcherQuery}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        placeholder="Open file…"
        isLoading={isSwitcherLoading}
        rightAccessory={<PaletteCloseButton onClick={closeSwitcher} />}
        inputProps={{
          // The palette input owns focus while the virtualized list owns the selection.
          role: "combobox",
          "aria-expanded": displayResults.length > 0,
          "aria-controls": "quick-switcher-results",
          "aria-activedescendant":
            switcherCanCreate && switcherSelectedIndex === displayResults.length
              ? "quick-switcher-create"
              : displayResults[switcherSelectedIndex]
                ? `quick-switcher-${switcherSelectedIndex}`
                : undefined,
          "aria-autocomplete": "list",
        }}
      />

      <div
        ref={parentRef}
        id="quick-switcher-results"
        // Virtualized result rows require an ARIA listbox container rather than native select.
        // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="listbox"
        aria-label="Files"
        className="max-h-[320px] overflow-y-auto px-2 basalt-slim-scroll"
      >
        {switcherError ? (
          <p className="px-4 py-3 text-sm text-[var(--sat-state-error)]">
            {switcherError}
          </p>
        ) : displayResults.length === 0 &&
          switcherQuery &&
          !isSwitcherLoading ? (
          <p className="px-4 py-3 text-sm text-[var(--sat-text-muted)]">
            No files found
          </p>
        ) : isSwitcherLoading && displayResults.length === 0 ? (
          <p className="px-4 py-3 text-sm text-[var(--sat-text-muted)]">
            Searching…
          </p>
        ) : (
          <div
            style={{
              height: rowVirtualizer.getTotalSize(),
              position: "relative",
            }}
          >
            {rowVirtualizer.getVirtualItems().map((vItem) => {
              const r = displayResults[vItem.index];
              return (
                <div
                  key={r.path}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${vItem.start}px)`,
                  }}
                >
                  <ResultRow
                    result={r}
                    isSelected={vItem.index === switcherSelectedIndex}
                    optionId={`quick-switcher-${vItem.index}`}
                    query={switcherQuery}
                    leafKind={leafKindMap?.[r.path]}
                    onSelect={handleSelectRow}
                  />
                </div>
              );
            })}
          </div>
        )}
        {switcherCanCreate && onCreate && (
          <CreateNoteRow
            query={switcherQuery.trim()}
            isSelected={switcherSelectedIndex === displayResults.length}
            optionId="quick-switcher-create"
            onClick={handleCreate}
            disabled={isCreating}
          />
        )}
        {createError && (
          <p className="px-4 py-3 text-sm text-[var(--sat-state-error)]">
            {createError}
          </p>
        )}
      </div>

      <PaletteShellFooter
        hints={[
          {
            icon: (
              <span className="flex items-center gap-0.5">
                <IconArrowUp size={10} />
                <IconArrowDown size={10} />
              </span>
            ),
            label: "navigate",
          },
          { icon: <IconCornerDownLeft size={10} />, label: "open" },
          {
            icon: (
              <span className="flex items-center gap-0.5 px-1 py-0.5 rounded bg-muted/20 border border-border/40 text-[9px] font-mono leading-none">
                ⌘↵
              </span>
            ),
            label: "split right",
          },
          {
            icon: (
              <span className="px-1 py-0.5 rounded text-[9px] uppercase leading-none">
                esc
              </span>
            ),
            label: "dismiss",
          },
        ]}
      />
    </PaletteShell>
  );
}
