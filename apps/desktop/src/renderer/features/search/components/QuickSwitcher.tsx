import { Icon } from "@workspace/ui/components/icons";
import {
  FilePicker,
  type PickerCandidate,
  type PickerControllerState,
} from "@workspace/ui/components/file-picker";
import { isMacUserAgent, leafModeOrDefault } from "@workspace/utils";
import { useCallback, useEffect, useMemo, useState } from "react";

import { canCreateSwitcher } from "../lib/searchApi";
import {
  toPickerCandidate,
  toPickerCandidateForPath,
} from "../lib/toPickerCandidate";
import { useSearchStore } from "../store";
import type { QuickSwitcherOpenOptions } from "../types";

export interface QuickSwitcherProps {
  /** Called when the user confirms a vault-relative path. */
  onOpen: (path: string, options?: QuickSwitcherOpenOptions) => void;
  /** Called when the user confirms the "Create new note: <query>" row. */
  onCreate?: (name: string) => boolean | Promise<boolean>;
  /** Optional recent paths (MRU) to prioritise on empty query. */
  recentPaths?: string[];
  /** Optional lazy getter for recent paths, invoked once on switcher open. */
  getRecentPaths?: () => string[];
}

/** The app-wide file picker: store-owned search, shared picker presentation. */
export function QuickSwitcher({
  onOpen,
  onCreate,
  recentPaths,
  getRecentPaths,
}: QuickSwitcherProps) {
  const isSwitcherOpen = useSearchStore((s) => s.isSwitcherOpen);
  const closeSwitcher = useSearchStore((s) => s.closeSwitcher);
  const switcherQuery = useSearchStore((s) => s.switcherQuery);
  const setSwitcherQuery = useSearchStore((s) => s.setSwitcherQuery);
  const runSwitcher = useSearchStore((s) => s.runSwitcher);
  const switcherResults = useSearchStore((s) => s.switcherResults);
  const isSwitcherLoading = useSearchStore((s) => s.isSwitcherLoading);
  const switcherError = useSearchStore((s) => s.switcherError);
  const modKey = isMacUserAgent() ? "⌘" : "Ctrl";
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  // Snapshot recents once: Overlays mounts this module only while the
  // switcher is open, so the mount-time read is the open-time read.
  const [recentPathsSnapshot] = useState<string[]>(() =>
    getRecentPaths ? getRecentPaths() : (recentPaths ?? []),
  );
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Fresh results (or an externally set query) restart selection at the
  // first row.
  useEffect(() => {
    setSelectedIndex(0);
  }, [switcherResults, switcherQuery]);

  const create = useCallback(async () => {
    if (isCreating) return false;
    setCreateError(null);
    setIsCreating(true);
    try {
      const ok = await onCreate?.(switcherQuery.trim());
      if (!ok) setCreateError("Could not create note");
      return ok === true;
    } finally {
      setIsCreating(false);
    }
  }, [onCreate, switcherQuery, isCreating]);

  const canCreate =
    Boolean(onCreate) && canCreateSwitcher(switcherQuery, switcherResults);

  // On an empty query the recents lead: each recent reuses its rich result
  // row when present and falls back to the path-only projection otherwise,
  // so every row carries the same icon/title/subtitle shape. Ranked results
  // stay untouched as soon as the user starts typing.
  const results = useMemo<PickerCandidate[]>(() => {
    const mapped = switcherResults.map(toPickerCandidate);
    if (switcherQuery.trim() || recentPathsSnapshot.length === 0)
      return mapped;
    const byId = new Map(mapped.map((c) => [c.id, c]));
    const recentIds = new Set(recentPathsSnapshot);
    return [
      ...recentPathsSnapshot.map(
        (path) => byId.get(path) ?? toPickerCandidateForPath(path),
      ),
      ...mapped.filter((c) => !recentIds.has(c.id)),
    ];
  }, [switcherQuery, switcherResults, recentPathsSnapshot]);

  const total = results.length + (canCreate ? 1 : 0);

  const controller: PickerControllerState = {
    query: switcherQuery,
    setQuery: (value) => {
      setSwitcherQuery(value);
      void runSwitcher(value);
    },
    results,
    selectedIndex,
    selectNext: () =>
      setSelectedIndex((i) => Math.min(i + 1, Math.max(total - 1, 0))),
    selectPrev: () => setSelectedIndex((i) => Math.max(i - 1, 0)),
    isLoading: isSwitcherLoading,
    error: switcherError,
    create,
    isCreating,
    createError,
  };

  const source = {
    query: async (): Promise<PickerCandidate[]> => [],
    placeholder: "Open file…",
    emptyLabel: "No files found",
    idPrefix: "quick-switcher",
    canCreate,
    footerHints: [
      {
        icon: (
          <span className="flex items-center gap-0.5">
            <Icon name="arrow-up" size={10} />
            <Icon name="arrow-down" size={10} />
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
    ],
  };

  return (
    <FilePicker
      open={isSwitcherOpen}
      source={source}
      controller={controller}
      onClose={closeSwitcher}
      onConfirm={(candidate, event) => {
        onOpen(candidate.id, {
          mode: leafModeOrDefault(
            event.nativeEvent as MouseEvent | KeyboardEvent,
          ),
        });
      }}
    />
  );
}
