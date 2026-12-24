import { useCallback, useEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import { expectSuccess } from "@workspace/platform";
import {
  basename,
  basenameWithoutMd,
  dirname,
  isBasePath,
  isMarkdownPath,
  joinPath,
} from "@workspace/utils";
import { getViewEndpoints } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import type { FolderEntryDialogState } from "../components/FolderEntryDialogs";
import { moveEntriesToFolder } from "../lib/folderMove";
import type { EnsureRangeResult } from "./useFolderView";
import type { FolderViewEntry } from "../types";

interface SelectionAnchor {
  path: string;
  index: number;
}

interface FolderEntrySelectionOptions {
  /** Dense resident entries (bounded); unloaded entries resolve by index. */
  entries: readonly FolderViewEntry[];
  totalCount: number;
  getEntryAt: (index: number) => FolderViewEntry | undefined;
  ensureRange: (start: number, end: number) => Promise<EnsureRangeResult>;
  fetchAllPaths: () => Promise<string[]>;
  indexForPath?: (path: string) => number;
  tab: { id: string; path: string };
  deleteEntry: (path: string) => Promise<void>;
  refresh: () => Promise<void>;
  onError: (message: string) => void;
  openEntry: (entry: FolderViewEntry, event?: ReactMouseEvent) => void;
}

/**
 * Selection over the full virtual index space. Select-all and shift
 * extension fetch the pages covering their range first, so they cover
 * unloaded ranges instead of only the resident subset; the anchor is kept
 * by virtual index, so it survives eviction of its page.
 */
export function useFolderEntrySelection({
  entries,
  totalCount,
  getEntryAt,
  ensureRange,
  fetchAllPaths,
  indexForPath,
  tab,
  deleteEntry,
  refresh,
  onError,
  openEntry,
}: FolderEntrySelectionOptions) {
  const services = useViewServices();
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [dialog, setDialog] = useState<FolderEntryDialogState>(null);
  const anchorRef = useRef<SelectionAnchor | null>(null);
  const indexByPathRef = useRef(new Map<string, number>());

  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  const selectedPathsRef = useRef(selectedPaths);
  selectedPathsRef.current = selectedPaths;
  const tabRef = useRef(tab);
  tabRef.current = tab;

  useEffect(() => {
    setSelectedPaths([]);
    anchorRef.current = null;
    indexByPathRef.current.clear();
    setDialog(null);
  }, [tab.path]);

  const clear = useCallback(() => {
    setSelectedPaths([]);
    anchorRef.current = null;
    indexByPathRef.current.clear();
  }, []);

  const rememberIndices = useCallback(
    (paths: readonly string[], firstIndex: number) => {
      paths.forEach((path, offset) => {
        indexByPathRef.current.set(path, firstIndex + offset);
      });
    },
    [],
  );

  const selectAll = useCallback(async () => {
    const paths = await fetchAllPaths();
    if (paths.length === 0) return;
    indexByPathRef.current.clear();
    rememberIndices(paths, 0);
    anchorRef.current = { path: paths[0]!, index: 0 };
    setSelectedPaths(paths);
  }, [fetchAllPaths, rememberIndices]);

  const fetchRangePaths = useCallback(
    async (start: number, end: number): Promise<string[]> => {
      const from = Math.max(0, Math.min(start, end));
      const to = Math.max(from, Math.max(start, end));
      await ensureRange(from, to);
      const paths: string[] = [];
      for (let index = from; index <= to; index++) {
        const entry = getEntryAt(index);
        if (entry) {
          paths.push(entry.path);
          indexByPathRef.current.set(entry.path, index);
        }
      }
      return paths;
    },
    [ensureRange, getEntryAt],
  );

  const extendSelectionTo = useCallback(
    async (targetIndex: number, anchorIndex?: number) => {
      const total = totalCount;
      if (total <= 0) return;
      const target = Math.min(total - 1, Math.max(0, Math.floor(targetIndex)));
      await ensureRange(
        Math.min(anchorRef.current?.index ?? anchorIndex ?? target, target),
        Math.max(anchorRef.current?.index ?? anchorIndex ?? target, target),
      );
      const anchorEntry =
        anchorRef.current &&
        getEntryAt(anchorRef.current.index)?.path === anchorRef.current.path
          ? anchorRef.current
          : null;
      const anchorIdx =
        anchorEntry?.index ??
        (anchorIndex !== undefined
          ? Math.min(total - 1, Math.max(0, Math.floor(anchorIndex)))
          : target);
      const anchorPath =
        getEntryAt(anchorIdx)?.path ?? anchorEntry?.path ?? null;
      if (anchorPath === null) {
        const targetPath = getEntryAt(target)?.path;
        if (!targetPath) return;
        anchorRef.current = { path: targetPath, index: target };
        indexByPathRef.current.set(targetPath, target);
        setSelectedPaths([targetPath]);
        return;
      }
      anchorRef.current = { path: anchorPath, index: anchorIdx };
      const from = Math.min(anchorIdx, target);
      const to = Math.max(anchorIdx, target);
      const paths: string[] = [];
      for (let index = from; index <= to; index++) {
        const entry = getEntryAt(index);
        if (entry) {
          paths.push(entry.path);
          indexByPathRef.current.set(entry.path, index);
        }
      }
      setSelectedPaths(paths);
    },
    [ensureRange, getEntryAt, totalCount],
  );

  const closeDialog = useCallback(() => setDialog(null), []);

  const openRow = useCallback(
    (entry: FolderViewEntry, event?: ReactMouseEvent, index?: number) => {
      // Middle-click falls through to open-in-new-tab; modifiers select.
      if (
        event &&
        (event.metaKey || event.ctrlKey || event.shiftKey) &&
        event.button !== 1
      ) {
        event.preventDefault();
        const entryIndex =
          index ??
          indexByPathRef.current.get(entry.path) ??
          indexForPath?.(entry.path) ??
          -1;
        if (event.shiftKey && anchorRef.current && entryIndex >= 0) {
          void extendSelectionTo(entryIndex, anchorRef.current.index);
          return;
        }
        if (entryIndex >= 0) {
          anchorRef.current = { path: entry.path, index: entryIndex };
          indexByPathRef.current.set(entry.path, entryIndex);
        }
        setSelectedPaths((current) =>
          current.includes(entry.path)
            ? current.filter((p) => p !== entry.path)
            : [...current, entry.path],
        );
        return;
      }
      clear();
      openEntry(entry, event);
    },
    [clear, extendSelectionTo, indexForPath, openEntry],
  );

  const moveToFolder = useCallback(
    async (sourcePaths: string[], folderPath: string) => {
      try {
        const moved = await moveEntriesToFolder(
          sourcePaths,
          folderPath,
          services.runPathMove,
        );
        clear();
        if (!moved) return;
        await refresh();
      } catch (error) {
        onError(String(error));
      }
    },
    [clear, onError, refresh, services],
  );

  const executeDeletePaths = useCallback(
    async (paths: string[]) => {
      try {
        await (services.endpoints ?? getViewEndpoints()).hostCommands
          .host_trash_paths({ paths })
          .then(expectSuccess);
        clear();
        await services.refreshVaultTree?.();
        await refresh();
      } catch (error) {
        onError(String(error));
      }
    },
    [clear, onError, refresh, services],
  );

  const resolveEntryAt = useCallback(
    async (path: string): Promise<FolderViewEntry | undefined> => {
      const resident = entriesRef.current.find((item) => item.path === path);
      if (resident) return resident;
      const index =
        indexByPathRef.current.get(path) ?? indexForPath?.(path) ?? -1;
      if (index < 0) return undefined;
      await ensureRange(index, index);
      return getEntryAt(index);
    },
    [ensureRange, getEntryAt, indexForPath],
  );

  const deleteSelected = useCallback(async () => {
    const selected = selectedPathsRef.current;
    if (!selected.length) return;
    // Non-empty-folder confirmation covers unloaded selected entries too:
    // resolve any selected path that is not resident by its virtual index.
    const resolved = new Map<string, FolderViewEntry>();
    const missing: string[] = [];
    for (const path of selected) {
      const entry = entriesRef.current.find((item) => item.path === path);
      if (entry) resolved.set(path, entry);
      else missing.push(path);
    }
    if (missing.length > 0) {
      const indices = missing
        .map(
          (path) =>
            indexByPathRef.current.get(path) ?? indexForPath?.(path) ?? -1,
        )
        .filter((index) => index >= 0)
        .sort((a, b) => a - b);
      const ranges: Array<[number, number]> = [];
      for (const index of indices) {
        const last = ranges[ranges.length - 1];
        if (last && index <= last[1] + 1) last[1] = index;
        else ranges.push([index, index]);
      }
      for (const [from, to] of ranges) await ensureRange(from, to);
      for (const path of missing) {
        const index =
          indexByPathRef.current.get(path) ?? indexForPath?.(path) ?? -1;
        const entry = index >= 0 ? getEntryAt(index) : undefined;
        if (entry) resolved.set(path, entry);
      }
    }
    const nonEmptyFolders = selected
      .map((path) => resolved.get(path))
      .filter(
        (entry): entry is FolderViewEntry =>
          entry !== undefined &&
          entry.is_folder &&
          (entry.child_count ?? 0) > 0,
      );
    if (nonEmptyFolders.length > 0) {
      const single = selected.length === 1 ? nonEmptyFolders[0] : undefined;
      setDialog({
        kind: "confirm-delete",
        title: single
          ? `Delete “${basename(single.path)}”?`
          : `Delete ${selected.length} selected items?`,
        description: single
          ? "This folder is not empty. Deleting it will also delete all of its contents."
          : "This selection includes non-empty folders. Deleting them will also delete all of their contents.",
        paths: [...selected],
      });
      return;
    }
    await executeDeletePaths(selected);
  }, [ensureRange, executeDeletePaths, getEntryAt, indexForPath]);

  const rename = useCallback((entry: FolderViewEntry) => {
    const current =
      entry.is_folder || !isMarkdownPath(entry.path)
        ? basename(entry.path)
        : basenameWithoutMd(entry.path);
    setDialog({ kind: "rename", entry, currentName: current, value: current });
  }, []);

  const setRenameValue = useCallback((value: string) => {
    setDialog((current) =>
      current?.kind === "rename" ? { ...current, value } : current,
    );
  }, []);

  const submitRename = useCallback(async () => {
    if (dialog?.kind !== "rename") return;
    const { entry, currentName, value } = dialog;
    setDialog(null);
    const next = value.trim();
    if (!next || next === currentName) return;
    const currentTab = tabRef.current;
    try {
      if (
        !entry.is_folder &&
        isMarkdownPath(entry.path) &&
        !isBasePath(entry.path)
      ) {
        if (entry.path === currentTab.path) {
          await services.renameNote({ ...currentTab, path: entry.path }, next);
        } else {
          await (services.endpoints ?? getViewEndpoints()).queries
            .rename_note({ path: entry.path, new_name: next })
            .then(expectSuccess);
        }
        await services.refreshVaultTree?.();
      } else {
        const from = entry.path;
        const to = joinPath(dirname(from), next);
        const applyMove = async () => {
          await (services.endpoints ?? getViewEndpoints()).queries
            .rename_path({ path: from, new_name: next })
            .then(expectSuccess);
          return [{ from, to }];
        };
        if (services.runPathMove) await services.runPathMove(applyMove);
        else await applyMove();
      }
      await refresh();
    } catch (error) {
      onError(String(error));
    }
  }, [dialog, onError, refresh, services]);

  const deleteRow = useCallback(
    async (entry: FolderViewEntry) => {
      if (entry.is_folder && (entry.child_count ?? 0) > 0) {
        setDialog({
          kind: "confirm-delete",
          title: `Delete “${basename(entry.path)}”?`,
          description:
            "This folder is not empty. Deleting it will also delete all of its contents.",
          paths: [entry.path],
          singleEntry: entry,
        });
        return;
      }
      try {
        await deleteEntry(entry.path);
      } catch (error) {
        onError(String(error));
      }
    },
    [deleteEntry, onError],
  );

  const confirmDelete = useCallback(async () => {
    if (dialog?.kind !== "confirm-delete") return;
    const { paths, singleEntry } = dialog;
    setDialog(null);
    if (singleEntry) {
      try {
        await deleteEntry(singleEntry.path);
      } catch (error) {
        onError(String(error));
      }
      return;
    }
    await executeDeletePaths(paths);
  }, [deleteEntry, dialog, executeDeletePaths, onError]);

  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      if (dialog !== null) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (
        target?.isContentEditable ||
        target?.matches("input, textarea, select")
      )
        return;
      const selected = selectedPathsRef.current;
      if (event.key === "Escape" && selected.length > 0) {
        event.preventDefault();
        clear();
      } else if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === "a"
      ) {
        event.preventDefault();
        void selectAll();
      } else if (event.key === "F2" && selected.length === 1) {
        const path = selected[0]!;
        const resident = entriesRef.current.find((item) => item.path === path);
        if (resident) {
          event.preventDefault();
          rename(resident);
        } else {
          void resolveEntryAt(path).then((entry) => {
            if (entry) rename(entry);
          });
        }
      } else if (
        (event.key === "Delete" || event.key === "Backspace") &&
        selected.length > 0
      ) {
        event.preventDefault();
        void deleteSelected();
      }
    },
    [clear, deleteSelected, dialog, rename, resolveEntryAt, selectAll],
  );

  return {
    selectedPaths,
    dialog,
    setRenameValue,
    submitRename,
    confirmDelete,
    closeDialog,
    clear,
    selectAll,
    extendSelectionTo,
    fetchRangePaths,
    openRow,
    moveToFolder,
    deleteSelected,
    rename,
    deleteRow,
    handleKeyDown,
  };
}
