import { Icon } from "@workspace/ui/components/icons";
import {
  FilePicker,
  type PickerCandidate,
  type PickerControllerState,
} from "@workspace/ui/components/file-picker";
import {
  isMacUserAgent,
  leafModeOrDefault,
  type LeafMode,
  type ListNavigationKeyEvent,
} from "@workspace/utils";
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";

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
  /** Called when the user confirms the "Create new note: <query>" row or a
   *  create keyboard shortcut. `options.mode` carries the modifier target. */
  onCreate?: (
    name: string,
    options?: QuickSwitcherOpenOptions,
  ) => boolean | Promise<boolean>;
  /** Optional recent paths (MRU) to prioritise on empty query. */
  recentPaths?: string[];
  /** Optional lazy getter for recent paths, invoked once on switcher open. */
  getRecentPaths?: () => string[];
}

const ID_PREFIX = "quick-switcher";
const LIST_ID = `${ID_PREFIX}-results`;
const CREATE_ID = `${ID_PREFIX}-create`;
const ROW_LIMIT = 20;

function isComposing(event: {
  isComposing?: boolean;
  keyCode?: number;
  nativeEvent?: { isComposing?: boolean; keyCode?: number };
}): boolean {
  return (
    event.isComposing === true ||
    event.keyCode === 229 ||
    event.nativeEvent?.isComposing === true ||
    event.nativeEvent?.keyCode === 229
  );
}

function KeyHint({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center rounded border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-1 py-0.5 sat-type-micro font-mono leading-none">
      {children}
    </span>
  );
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
  const altKey = isMacUserAgent() ? "⌥" : "Alt";
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const isCreatingRef = useRef(false);
  // FilePicker's create-row confirmation invokes `create()` without the
  // originating event; capture handlers record the modifier target first.
  const pendingCreateModeRef = useRef<LeafMode>("current");
  // Snapshot recents once: Overlays mounts this module only while the
  // switcher is open, so the mount-time read is the open-time read.
  const [recentPathsSnapshot] = useState<string[]>(() =>
    getRecentPaths ? getRecentPaths() : (recentPaths ?? []),
  );

  const results = useMemo<PickerCandidate[]>(() => {
    const mapped = switcherResults
      .slice(0, ROW_LIMIT)
      .map(toPickerCandidate);
    if (switcherQuery.trim()) return mapped;

    // Empty query: MRU recents lead, reusing a rich result row when one is
    // available and falling back to the path projection otherwise. Every
    // path appears once and the merged list stays bounded to ROW_LIMIT.
    const byId = new Map(mapped.map((c) => [c.id, c]));
    const seen = new Set<string>();
    const merged: PickerCandidate[] = [];
    for (const path of recentPathsSnapshot) {
      if (seen.has(path)) continue;
      seen.add(path);
      merged.push(byId.get(path) ?? toPickerCandidateForPath(path));
      if (merged.length >= ROW_LIMIT) return merged;
    }
    for (const candidate of mapped) {
      if (seen.has(candidate.id)) continue;
      seen.add(candidate.id);
      merged.push(candidate);
      if (merged.length >= ROW_LIMIT) break;
    }
    return merged;
  }, [switcherQuery, switcherResults, recentPathsSnapshot]);

  const create = useCallback(
    async (requestedMode?: LeafMode): Promise<boolean> => {
      const trimmed = switcherQuery.trim();
      const mode = requestedMode ?? pendingCreateModeRef.current;
      pendingCreateModeRef.current = "current";
      if (!onCreate || !trimmed || isCreatingRef.current) return false;
      isCreatingRef.current = true;
      setCreateError(null);
      setIsCreating(true);
      try {
        const ok =
          mode === "current"
            ? await onCreate(trimmed)
            : await onCreate(trimmed, { mode });
        if (!ok) setCreateError("Could not create note");
        return ok === true;
      } catch {
        setCreateError("Could not create note");
        return false;
      } finally {
        isCreatingRef.current = false;
        setIsCreating(false);
      }
    },
    [onCreate, switcherQuery],
  );

  const createAndClose = useCallback(
    async (mode?: LeafMode): Promise<boolean> => {
      const ok = await create(mode);
      if (ok) closeSwitcher();
      return ok;
    },
    [closeSwitcher, create],
  );

  const applyQuery = useCallback(
    (value: string) => {
      setSwitcherQuery(value);
      void runSwitcher(value);
    },
    [runSwitcher, setSwitcherQuery],
  );

  // Fallback create row: non-empty query, no ordinary candidate rows, and the
  // canonical collision guard permits creation.
  const canCreate =
    Boolean(onCreate) &&
    switcherQuery.trim().length > 0 &&
    results.length === 0 &&
    canCreateSwitcher(switcherQuery, switcherResults);

  const handleKeyDownCapture = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" || isComposing(event)) return;
    if (event.shiftKey) {
      // Shift+Enter / Mod+Shift+Enter create from the trimmed query regardless
      // of the highlighted row; consume before the shell's Enter handler.
      event.preventDefault();
      event.stopPropagation();
      const trimmed = switcherQuery.trim();
      if (!trimmed || !onCreate || isCreatingRef.current) return;
      void createAndClose(leafModeOrDefault(event.nativeEvent));
      return;
    }
    pendingCreateModeRef.current = leafModeOrDefault(event.nativeEvent);
  };

  const handleClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    pendingCreateModeRef.current = leafModeOrDefault(event.nativeEvent);
  };

  const handleAuxClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.button !== 1) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const row = target.closest('[role="option"]') as HTMLElement | null;
    if (!row) return;
    event.preventDefault();
    event.stopPropagation();
    const mode = leafModeOrDefault(event.nativeEvent);
    if (row.id === CREATE_ID) {
      if (!canCreate) return;
      void createAndClose(mode);
      return;
    }
    const itemPrefix = `${LIST_ID}-item-`;
    if (!row.id.startsWith(itemPrefix)) return;
    const index = Number(row.id.slice(itemPrefix.length));
    const candidate = results[index];
    if (!candidate) return;
    onOpen(candidate.id, { mode });
    closeSwitcher();
  };

  const controller: PickerControllerState = {
    query: switcherQuery,
    setQuery: applyQuery,
    results,
    isLoading: isSwitcherLoading,
    error: switcherError,
    create: () => create(),
    isCreating,
    createError,
  };

  const source = {
    query: async (): Promise<PickerCandidate[]> => [],
    placeholder: "Open file…",
    emptyLabel: "No files found",
    idPrefix: ID_PREFIX,
    canCreate,
    onTab: ({
      query,
      candidate,
      event,
    }: {
      query: string;
      candidate: PickerCandidate | null;
      event: ListNavigationKeyEvent;
    }) => {
      if (isComposing(event) || !candidate?.title) return;
      const next =
        candidate.title === query
          ? `${candidate.title}/`
          : candidate.title;
      applyQuery(next);
    },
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
        icon: <Icon name="corner-down-left" size={10} />,
        label: "open",
      },
      {
        icon: <KeyHint>{modKey}↵</KeyHint>,
        label: "new tab",
      },
      {
        icon: (
          <KeyHint>
            {modKey}
            {altKey}↵
          </KeyHint>
        ),
        label: "split",
      },
      {
        icon: <KeyHint>⇧↵</KeyHint>,
        label: "create",
      },
      {
        icon: <KeyHint>esc</KeyHint>,
        label: "dismiss",
      },
    ],
  };

  return (
    <div
      className="contents"
      onKeyDownCapture={handleKeyDownCapture}
      onClickCapture={handleClickCapture}
      onAuxClickCapture={handleAuxClickCapture}
    >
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
    </div>
  );
}
