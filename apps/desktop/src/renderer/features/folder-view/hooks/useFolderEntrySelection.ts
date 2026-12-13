import { useEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import { expectSuccess, queries, trashPaths } from "@workspace/platform";
import { basename, basenameWithoutMd, isBasePath, isMarkdownPath } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import type { FolderEntryDialogState } from "../components/FolderEntryDialogs";
import { moveEntriesToFolder } from "../lib/folderMove";
import type { FolderViewEntry } from "../types";

interface FolderEntrySelectionOptions {
  entries: readonly FolderViewEntry[];
  orderedEntries: readonly FolderViewEntry[];
  tab: { id: string; path: string };
  deleteEntry: (path: string) => Promise<void>;
  refresh: () => Promise<void>;
  onError: (message: string) => void;
  openEntry: (entry: FolderViewEntry, event?: ReactMouseEvent) => void;
}

export function useFolderEntrySelection({
  entries,
  orderedEntries,
  tab,
  deleteEntry,
  refresh,
  onError,
  openEntry,
}: FolderEntrySelectionOptions) {
  const services = useViewServices();
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [dialog, setDialog] = useState<FolderEntryDialogState>(null);
  const anchorRef = useRef<string | null>(null);

  useEffect(() => {
    setSelectedPaths([]);
    anchorRef.current = null;
    setDialog(null);
  }, [tab.path]);

  const clear = () => {
    setSelectedPaths([]);
    anchorRef.current = null;
  };

  const selectAll = () => {
    const paths = orderedEntries.map((entry) => entry.path);
    setSelectedPaths(paths);
    anchorRef.current = paths[0] ?? null;
  };

  const extendSelectionTo = (path: string, fromPath?: string) => {
    const paths = orderedEntries.map((entry) => entry.path);
    const end = paths.indexOf(path);
    if (end < 0) return;
    const anchor =
      anchorRef.current && paths.includes(anchorRef.current)
        ? anchorRef.current
        : (selectedPaths[0] ?? fromPath ?? path);
    const start = paths.indexOf(anchor);
    if (start < 0) {
      anchorRef.current = path;
      setSelectedPaths([path]);
      return;
    }
    anchorRef.current = anchor;
    setSelectedPaths(paths.slice(Math.min(start, end), Math.max(start, end) + 1));
  };

  const closeDialog = () => setDialog(null);

  const openRow = (entry: FolderViewEntry, event?: ReactMouseEvent) => {
    // Middle-click falls through to open-in-new-tab; modifiers select.
    if (event && (event.metaKey || event.ctrlKey || event.shiftKey) && event.button !== 1) {
      {
        event.preventDefault();
        const paths = orderedEntries.map((item) => item.path);
        if (event.shiftKey && anchorRef.current) {
          const start = paths.indexOf(anchorRef.current);
          const end = paths.indexOf(entry.path);
          if (start >= 0 && end >= 0) {
            setSelectedPaths(paths.slice(Math.min(start, end), Math.max(start, end) + 1));
            return;
          }
        }
        anchorRef.current = entry.path;
        setSelectedPaths((current) =>
          current.includes(entry.path)
            ? current.filter((p) => p !== entry.path)
            : [...current, entry.path],
        );
        return;
      }
    }
    clear();
    openEntry(entry, event);
  };

  const moveToFolder = async (sourcePaths: string[], folderPath: string) => {
    try {
      const moved = await moveEntriesToFolder(sourcePaths, folderPath);
      clear();
      if (!moved) return;
      await services.refreshVaultTree?.();
      await refresh();
    } catch (error) {
      onError(String(error));
    }
  };

  const executeDeletePaths = async (paths: string[]) => {
    try {
      await trashPaths(paths);
      clear();
      await services.refreshVaultTree?.();
      await refresh();
    } catch (error) {
      onError(String(error));
    }
  };

  const deleteSelected = async () => {
    if (!selectedPaths.length) return;
    const nonEmptyFolders = entries.filter(
      (entry) =>
        selectedPaths.includes(entry.path) && entry.is_folder && (entry.child_count ?? 0) > 0,
    );
    if (nonEmptyFolders.length > 0) {
      const single = selectedPaths.length === 1 ? nonEmptyFolders[0] : undefined;
      setDialog({
        kind: "confirm-delete",
        title: single ? `Delete “${basename(single.path)}”?` : `Delete ${selectedPaths.length} selected items?`,
        description: single
          ? "This folder is not empty. Deleting it will also delete all of its contents."
          : "This selection includes non-empty folders. Deleting them will also delete all of their contents.",
        paths: [...selectedPaths],
      });
      return;
    }
    await executeDeletePaths(selectedPaths);
  };

  const rename = (entry: FolderViewEntry) => {
    const current =
      entry.is_folder || !isMarkdownPath(entry.path) ? basename(entry.path) : basenameWithoutMd(entry.path);
    setDialog({ kind: "rename", entry, currentName: current, value: current });
  };

  const setRenameValue = (value: string) => {
    setDialog((current) => (current?.kind === "rename" ? { ...current, value } : current));
  };

  const submitRename = async () => {
    if (dialog?.kind !== "rename") return;
    const { entry, currentName, value } = dialog;
    setDialog(null);
    const next = value.trim();
    if (!next || next === currentName) return;
    try {
      if (!entry.is_folder && isMarkdownPath(entry.path) && !isBasePath(entry.path)) {
        if (entry.path === tab.path) {
          await services.renameNote({ ...tab, path: entry.path }, next);
        } else {
          await queries.rename_note({ path: entry.path, new_name: next }).then(expectSuccess);
        }
      } else {
        await queries.rename_path({ path: entry.path, new_name: next }).then(expectSuccess);
      }
      await services.refreshVaultTree?.();
      await refresh();
    } catch (error) {
      onError(String(error));
    }
  };

  const deleteRow = async (entry: FolderViewEntry) => {
    if (entry.is_folder && (entry.child_count ?? 0) > 0) {
      setDialog({
        kind: "confirm-delete",
        title: `Delete “${basename(entry.path)}”?`,
        description: "This folder is not empty. Deleting it will also delete all of its contents.",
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
  };

  const confirmDelete = async () => {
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
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (dialog !== null) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.isContentEditable || target?.matches("input, textarea, select")) return;
    if (event.key === "Escape" && selectedPaths.length > 0) {
      event.preventDefault();
      clear();
    } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      selectAll();
    } else if (event.key === "F2" && selectedPaths.length === 1) {
      const entry = entries.find((item) => item.path === selectedPaths[0]);
      if (entry) {
        event.preventDefault();
        rename(entry);
      }
    } else if ((event.key === "Delete" || event.key === "Backspace") && selectedPaths.length > 0) {
      event.preventDefault();
      void deleteSelected();
    }
  };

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
    openRow,
    moveToFolder,
    deleteSelected,
    rename,
    deleteRow,
    handleKeyDown,
  };
}
