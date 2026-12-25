import { expectSuccess, type EndpointTables } from "@workspace/platform";
import {
  basename,
  basenameWithoutMd,
  dirname,
  isBasePath,
  isMarkdownPath,
  joinPath,
} from "@workspace/utils";
import { signal, type ReadonlySignal } from "@workspace/utils/pure";
import type { ViewServices } from "@workspace/app-api";
import { moveEntriesToFolder } from "./folderMove";
import type { EnsureRangeResult } from "./folderDataSource";
import type { FolderViewEntry } from "../types";

export interface SelectionAnchor {
  path: string;
  index: number;
}

export type FolderEntryDialogState =
  | { kind: "rename"; entry: FolderViewEntry; currentName: string; value: string }
  | {
      kind: "confirm-delete";
      title: string;
      description: string;
      paths: string[];
      singleEntry?: FolderViewEntry;
    }
  | null;

export interface FolderSelectionOptions {
  getEntries: () => readonly FolderViewEntry[];
  getTotalCount: () => number;
  getEntryAt: (index: number) => FolderViewEntry | undefined;
  ensureRange: (start: number, end: number) => Promise<EnsureRangeResult>;
  fetchAllPaths: () => Promise<string[]>;
  indexForPath?: (path: string) => number;
  tab: { id: string; path: string };
  deleteEntry: (path: string) => Promise<void>;
  refresh: () => Promise<void>;
  onError: (message: string) => void;
  openEntry: (entry: FolderViewEntry, event?: MouseEvent) => void;
  services?: ViewServices;
}

/** Selection over the full virtual index space; view-owned signal state. */
export function createFolderSelection(options: FolderSelectionOptions) {
  const services = options.services;
  if (!services) {
    throw new Error("folder-view selection requires view services");
  }
  const endpoints = (): EndpointTables => {
    if (!services.endpoints) {
      throw new Error("folder-view selection requires view service endpoints");
    }
    return services.endpoints;
  };
  const selectedPaths = signal<string[]>([]);
  const dialog = signal<FolderEntryDialogState>(null);
  const anchor: { current: SelectionAnchor | null } = { current: null };
  const indexByPath = new Map<string, number>();
  let disposed = false;

  const clear = () => {
    selectedPaths.set([]);
    anchor.current = null;
    indexByPath.clear();
  };

  const rememberIndices = (paths: readonly string[], firstIndex: number) => {
    paths.forEach((path, offset) => {
      indexByPath.set(path, firstIndex + offset);
    });
  };

  const selectAll = async () => {
    const paths = await options.fetchAllPaths();
    if (disposed || paths.length === 0) return;
    indexByPath.clear();
    rememberIndices(paths, 0);
    anchor.current = { path: paths[0]!, index: 0 };
    selectedPaths.set(paths);
  };

  const extendSelectionTo = async (
    targetIndex: number,
    anchorIndex?: number,
  ) => {
    const total = options.getTotalCount();
    if (disposed || total <= 0) return;
    const target = Math.min(total - 1, Math.max(0, Math.floor(targetIndex)));
    await options.ensureRange(
      Math.min(anchor.current?.index ?? anchorIndex ?? target, target),
      Math.max(anchor.current?.index ?? anchorIndex ?? target, target),
    );
    if (disposed) return;
    const anchorEntry =
      anchor.current &&
      options.getEntryAt(anchor.current.index)?.path === anchor.current.path
        ? anchor.current
        : null;
    const anchorIdx =
      anchorEntry?.index ??
      (anchorIndex !== undefined
        ? Math.min(total - 1, Math.max(0, Math.floor(anchorIndex)))
        : target);
    const anchorPath =
      options.getEntryAt(anchorIdx)?.path ?? anchorEntry?.path ?? null;
    if (anchorPath === null) {
      const targetPath = options.getEntryAt(target)?.path;
      if (!targetPath) return;
      anchor.current = { path: targetPath, index: target };
      indexByPath.set(targetPath, target);
      selectedPaths.set([targetPath]);
      return;
    }
    anchor.current = { path: anchorPath, index: anchorIdx };
    const from = Math.min(anchorIdx, target);
    const to = Math.max(anchorIdx, target);
    const paths: string[] = [];
    for (let index = from; index <= to; index++) {
      const entry = options.getEntryAt(index);
      if (entry) {
        paths.push(entry.path);
        indexByPath.set(entry.path, index);
      }
    }
    selectedPaths.set(paths);
  };

  const closeDialog = () => dialog.set(null);

  const openRow = (
    entry: FolderViewEntry,
    event?: MouseEvent,
    index?: number,
  ) => {
    if (
      event &&
      (event.metaKey || event.ctrlKey || event.shiftKey) &&
      event.button !== 1
    ) {
      event.preventDefault();
      const entryIndex =
        index ??
        indexByPath.get(entry.path) ??
        options.indexForPath?.(entry.path) ??
        -1;
      if (event.shiftKey && anchor.current && entryIndex >= 0) {
        void extendSelectionTo(entryIndex, anchor.current.index);
        return;
      }
      if (entryIndex >= 0) {
        anchor.current = { path: entry.path, index: entryIndex };
        indexByPath.set(entry.path, entryIndex);
      }
      const current = selectedPaths.peek();
      selectedPaths.set(
        current.includes(entry.path)
          ? current.filter((p) => p !== entry.path)
          : [...current, entry.path],
      );
      return;
    }
    clear();
    options.openEntry(entry, event);
  };

  const moveToFolder = async (
    sourcePaths: string[],
    folderPath: string,
  ) => {
    try {
      const moved = await moveEntriesToFolder(
        sourcePaths,
        folderPath,
        services.runPathMove,
        endpoints().queries,
      );
      clear();
      if (!moved) return;
      await options.refresh();
    } catch (error) {
      options.onError(String(error));
    }
  };

  const executeDeletePaths = async (paths: string[]) => {
    try {
      await endpoints().hostCommands
        .host_trash_paths({ paths })
        .then(expectSuccess);
      clear();
      await services.refreshVaultTree?.();
      await options.refresh();
    } catch (error) {
      options.onError(String(error));
    }
  };

  const resolveEntryAt = async (
    path: string,
  ): Promise<FolderViewEntry | undefined> => {
    const resident = options
      .getEntries()
      .find((item) => item.path === path);
    if (resident) return resident;
    const index =
      indexByPath.get(path) ?? options.indexForPath?.(path) ?? -1;
    if (index < 0) return undefined;
    await options.ensureRange(index, index);
    return options.getEntryAt(index);
  };

  const deleteSelected = async () => {
    const selected = selectedPaths.peek();
    if (!selected.length) return;
    const resolved = new Map<string, FolderViewEntry>();
    const missing: string[] = [];
    const residentEntries = options.getEntries();
    for (const path of selected) {
      const entry = residentEntries.find((item) => item.path === path);
      if (entry) resolved.set(path, entry);
      else missing.push(path);
    }
    if (missing.length > 0) {
      const indices = missing
        .map(
          (path) =>
            indexByPath.get(path) ?? options.indexForPath?.(path) ?? -1,
        )
        .filter((index) => index >= 0)
        .sort((a, b) => a - b);
      const ranges: Array<[number, number]> = [];
      for (const index of indices) {
        const last = ranges[ranges.length - 1];
        if (last && index <= last[1] + 1) last[1] = index;
        else ranges.push([index, index]);
      }
      for (const [from, to] of ranges) await options.ensureRange(from, to);
      for (const path of missing) {
        const index =
          indexByPath.get(path) ?? options.indexForPath?.(path) ?? -1;
        const entry = index >= 0 ? options.getEntryAt(index) : undefined;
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
      dialog.set({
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
  };

  const rename = (entry: FolderViewEntry) => {
    const current =
      entry.is_folder || !isMarkdownPath(entry.path)
        ? basename(entry.path)
        : basenameWithoutMd(entry.path);
    dialog.set({ kind: "rename", entry, currentName: current, value: current });
  };

  const setRenameValue = (value: string) => {
    dialog.update((current) =>
      current?.kind === "rename" ? { ...current, value } : current,
    );
  };

  const submitRename = async () => {
    const current = dialog.peek();
    if (current?.kind !== "rename") return;
    const { entry, currentName, value } = current;
    dialog.set(null);
    const next = value.trim();
    if (!next || next === currentName) return;
    const tab = options.tab;
    try {
      if (
        !entry.is_folder &&
        isMarkdownPath(entry.path) &&
        !isBasePath(entry.path)
      ) {
        if (entry.path === tab.path && services.renameNote) {
          await services.renameNote(
            { id: tab.id, path: entry.path },
            next,
          );
        } else {
          await endpoints().queries
            .rename_note({ path: entry.path, new_name: next })
            .then(expectSuccess);
        }
        await services.refreshVaultTree?.();
      } else {
        const from = entry.path;
        const to = joinPath(dirname(from), next);
        const applyMove = async () => {
          await endpoints().queries
            .rename_path({ path: from, new_name: next })
            .then(expectSuccess);
          return [{ from, to }];
        };
        if (services.runPathMove) await services.runPathMove(applyMove);
        else await applyMove();
      }
      await options.refresh();
    } catch (error) {
      options.onError(String(error));
    }
  };

  const deleteRow = async (entry: FolderViewEntry) => {
    if (entry.is_folder && (entry.child_count ?? 0) > 0) {
      dialog.set({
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
      await options.deleteEntry(entry.path);
    } catch (error) {
      options.onError(String(error));
    }
  };

  const confirmDelete = async () => {
    const current = dialog.peek();
    if (current?.kind !== "confirm-delete") return;
    const { paths, singleEntry } = current;
    dialog.set(null);
    if (singleEntry) {
      try {
        await options.deleteEntry(singleEntry.path);
      } catch (error) {
        options.onError(String(error));
      }
      return;
    }
    await executeDeletePaths(paths);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (disposed || dialog.peek() !== null) return;
    const target =
      event.target instanceof HTMLElement ? event.target : null;
    if (
      target?.isContentEditable ||
      target?.matches("input, textarea, select")
    ) {
      return;
    }
    const selected = selectedPaths.peek();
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
      const resident = options
        .getEntries()
        .find((item) => item.path === path);
      if (resident) {
        event.preventDefault();
        rename(resident);
      } else {
        void resolveEntryAt(path).then((entry) => {
          if (entry && !disposed) rename(entry);
        });
      }
    } else if (
      (event.key === "Delete" || event.key === "Backspace") &&
      selected.length > 0
    ) {
      event.preventDefault();
      void deleteSelected();
    }
  };

  return {
    selectedPaths: selectedPaths as ReadonlySignal<string[]>,
    dialog: dialog as ReadonlySignal<FolderEntryDialogState>,
    setRenameValue,
    submitRename,
    confirmDelete,
    closeDialog,
    clear,
    selectAll,
    extendSelectionTo,
    openRow,
    moveToFolder,
    deleteSelected,
    rename,
    deleteRow,
    handleKeyDown,
    dispose() {
      disposed = true;
      clear();
      dialog.set(null);
    },
  };
}

export type FolderSelection = ReturnType<typeof createFolderSelection>;
