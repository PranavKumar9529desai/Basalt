import { Icon } from "@workspace/ui/components/icons";
import {
  FilePicker,
  type PickerCandidate,
  type PickerControllerState,
} from "@workspace/ui/components/file-picker";
import { isMacUserAgent, leafModeOrDefault } from "@workspace/utils";
import { useCallback, useEffect, useState } from "react";

import { canCreateSwitcher } from "../lib/searchApi";
import { toPickerCandidate } from "../lib/toPickerCandidate";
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

/** The app-wide file picker: store-owned state, shared picker presentation. */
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
  const switcherSelectedIndex = useSearchStore((s) => s.switcherSelectedIndex);
  const switcherSelectNext = useSearchStore((s) => s.switcherSelectNext);
  const switcherSelectPrev = useSearchStore((s) => s.switcherSelectPrev);
  const isSwitcherLoading = useSearchStore((s) => s.isSwitcherLoading);
  const switcherError = useSearchStore((s) => s.switcherError);
  const modKey = isMacUserAgent() ? "⌘" : "Ctrl";
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [recents, setRecents] = useState<string[]>(recentPaths ?? []);

  useEffect(() => {
    if (!isSwitcherOpen) return;
    setRecents(getRecentPaths ? getRecentPaths() : (recentPaths ?? []));
  }, [isSwitcherOpen, getRecentPaths, recentPaths]);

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

  const controller: PickerControllerState = {
    query: switcherQuery,
    setQuery: (value) => {
      setSwitcherQuery(value);
      void runSwitcher(value);
    },
    results: switcherResults.map(toPickerCandidate),
    selectedIndex: switcherSelectedIndex,
    selectNext: switcherSelectNext,
    selectPrev: switcherSelectPrev,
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
    recents,
    canCreate: Boolean(onCreate) && canCreateSwitcher(switcherQuery, switcherResults),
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
