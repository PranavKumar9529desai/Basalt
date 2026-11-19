import {
  PaletteCloseButton,
  PaletteShell,
  PaletteShellFooter,
  PaletteShellHeader,
} from "@workspace/ui/components/palette-shell";
import {
  IconArrowDown,
  IconArrowUp,
  IconSearch,
} from "@tabler/icons-react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { label } from "@workspace/ui";
import { isMacUserAgent, leafModeOrDefault } from "@workspace/utils";
import { buildSwitcherRows, flatIndexForFile } from "../lib/switcherRows";
import { useSearchStore } from "../store";
import type { FileResult, QuickSwitcherOpenOptions } from "../types";
import { CreateNoteRow, ResultRow } from "./SwitcherRows";

export interface QuickSwitcherProps {
  /** Called when the user confirms a vault-relative path. */
  onOpen: (path: string, options?: QuickSwitcherOpenOptions) => void;
  /** Called when the user confirms the "Create new note: <query>" row. */
  onCreate?: (name: string) => boolean | Promise<boolean>;
  /** Optional lookup map for cached leafKind per path. */
  leafKindMap?: Record<string, string | null | undefined>;
  /** Optional recent paths (MRU) to prioritize on empty query. */
  recentPaths?: string[];
  /** Optional lazy getter for recent paths, invoked once on switcher open. */
  getRecentPaths?: () => string[];
  /** Vault name shown in the context strip; falls back to "Vault". */
  vaultName?: string | null;
}

export function QuickSwitcher({
  onOpen,
  onCreate,
  leafKindMap,
  recentPaths,
  getRecentPaths,
  vaultName,
}: QuickSwitcherProps) {
  const isSwitcherOpen = useSearchStore((s) => s.isSwitcherOpen);
  const closeSwitcher = useSearchStore((s) => s.closeSwitcher);
  const switcherQuery = useSearchStore((s) => s.switcherQuery);
  const setSwitcherQuery = useSearchStore((s) => s.setSwitcherQuery);
  const runSwitcher = useSearchStore((s) => s.runSwitcher);
  const switcherResults = useSearchStore((s) => s.switcherResults);
  const switcherSelectedIndex = useSearchStore((s) => s.switcherSelectedIndex);
  const switcherSelectNext = useSearchStore((s) => s.switcherSelectNext);
  const switcherSelectPrev = useSearchStore((s) => s.switcherSelectPrev);
  const isSwitcherLoading = useSearchStore((s) => s.isSwitcherLoading);
  const switcherError = useSearchStore((s) => s.switcherError);
  const switcherCanCreate = useSearchStore((s) => s.switcherCanCreate);
  const deferredQuery = useDeferredValue(switcherQuery);
  const parentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [loadedRecentPaths, setLoadedRecentPaths] = useState<string[]>(
    recentPaths ?? [],
  );
  const modKey = isMacUserAgent() ? "⌘" : "Ctrl";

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

  const switcherRows = useMemo(
    () => buildSwitcherRows(displayResults, loadedRecentPaths, switcherQuery),
    [displayResults, loadedRecentPaths, switcherQuery],
  );

  const rowVirtualizer = useVirtualizer({
    count: switcherRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: (index) =>
      switcherRows[index]?.kind === "group" ? 28 : 46,
    overscan: 8,
    paddingStart: 4,
    paddingEnd: 4,
    initialRect: { width: 680, height: 360 },
  });

  const selectedFlatIndex =
    switcherSelectedIndex < displayResults.length
      ? flatIndexForFile(switcherRows, switcherSelectedIndex)
      : undefined;

  // Focus input when modal opens.
  useEffect(() => {
    if (isSwitcherOpen) {
      const timer = setTimeout(() => inputRef.current?.focus(), 0);
      return () => clearTimeout(timer);
    }
  }, [isSwitcherOpen]);

  // Keep the selected row visible without stealing focus from the input.
  useEffect(() => {
    if (selectedFlatIndex !== undefined) {
      rowVirtualizer.scrollToIndex(selectedFlatIndex, { align: "auto" });
    }
  }, [selectedFlatIndex, rowVirtualizer]);

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const q = e.target.value;
      setSwitcherQuery(q);
      void runSwitcher(q);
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
          onOpen(result.path, { mode: leafModeOrDefault(e.nativeEvent) });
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
      maxWidth="sm:max-w-[720px]"
    >
      <div className="flex h-9 items-center gap-2 border-b border-[var(--sat-layout-border)] px-4 sat-type-label text-[var(--sat-text-muted)]">
        <span className="size-1.5 shrink-0 rounded-full bg-[var(--sat-accent-primary)]" />
        <span className="min-w-0 truncate text-[var(--sat-text-secondary)]">
          {vaultName ?? "Vault"}
        </span>
        <span className="shrink-0 text-[var(--sat-text-faint)]">/</span>
        <span className="shrink-0">Quick switcher</span>
      </div>

      <PaletteShellHeader
        size="large"
        inputRef={inputRef}
        value={switcherQuery}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        placeholder="Open file…"
        isLoading={isSwitcherLoading}
        leadingIcon={<IconSearch size={18} stroke={1.75} />}
        rightAccessory={<PaletteCloseButton onClick={closeSwitcher} />}
        inputProps={{
          // The palette input owns focus while the virtualized list owns the selection.
          role: "combobox",
          "aria-expanded": displayResults.length > 0 || switcherCanCreate,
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
        // eslint-disable-next-line jsx-a11y/prefer-tag-over-role -- virtualized rows need a listbox container; no native equivalent scales
        role="listbox"
        aria-label="Files"
        className="max-h-[min(360px,50vh)] overflow-y-auto px-2 basalt-slim-scroll"
      >
        {switcherError ? (
          <p className="px-4 py-3 sat-type-body text-[var(--sat-state-danger)]">
            {switcherError}
          </p>
        ) : displayResults.length === 0 &&
          switcherQuery &&
          !isSwitcherLoading ? (
          <p className="px-4 py-3 sat-type-body text-[var(--sat-text-muted)]">
            No files found
          </p>
        ) : isSwitcherLoading && displayResults.length === 0 ? (
          <p className="px-4 py-3 sat-type-body text-[var(--sat-text-muted)]">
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
              const row = switcherRows[vItem.index];
              if (!row) return null;
              return (
                <div
                  key={row.key}
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: "100%",
                    transform: `translateY(${vItem.start}px)`,
                  }}
                >
                  {row.kind === "group" ? (
                    <div
                      role="presentation"
                      className="flex h-7 items-center px-3 sat-type-label font-medium text-[var(--sat-text-muted)]"
                    >
                      {row.label}
                    </div>
                  ) : (
                    <ResultRow
                      result={row.result}
                      isSelected={row.fileIndex === switcherSelectedIndex}
                      optionId={`quick-switcher-${row.fileIndex}`}
                      query={deferredQuery}
                      leafKind={leafKindMap?.[row.result.path]}
                      onSelect={handleSelectRow}
                    />
                  )}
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
          <p className="px-4 py-3 sat-type-body text-[var(--sat-state-danger)]">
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
          {
            icon: (
              <span className="flex items-center rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 sat-type-micro font-mono leading-none">
                {modKey}↵
              </span>
            ),
            label: "new",
          },
          {
            icon: (
              <span className="flex items-center rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 sat-type-micro font-mono leading-none">
                esc
              </span>
            ),
            label: "",
          },
        ]}
      />
    </PaletteShell>
  );
}
