import { useEffect, useRef, useState } from "react";
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
} from "react";
import { expectSuccess, queries, trashPaths } from "@workspace/platform";
import {
  basename,
  basenameWithoutMd,
  folderUriFor,
  isBasePath,
  isMarkdownPath,
} from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import type { FolderEntryDialogState } from "../components/FolderEntryDialogs";
import { moveEntriesToFolder } from "../lib/folderMove";
import { pathForRowKey, rowKey } from "../lib/rowIdentity";
import type { BaseRow } from "../types";

interface FolderEntrySelectionOptions {
  rows: BaseRow[];
  orderedRows: BaseRow[];
  tab: { id: string; path: string };
  selectionEnabled?: boolean;
  deleteEntry: (path: string) => Promise<void>;
  refresh: () => Promise<void>;
  onError: (message: string) => void;
  openPath: (path: string, event?: ReactMouseEvent) => void;
}

export function useFolderEntrySelection({
  rows,
  orderedRows,
  tab,
  selectionEnabled = true,
  deleteEntry,
  refresh,
  onError,
  openPath,
}: FolderEntrySelectionOptions) {
  const services = useViewServices();
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [dialog, setDialog] = useState<FolderEntryDialogState>(null);
  const anchorKey = useRef<string | null>(null);

  const effectiveSelectedPaths = selectionEnabled ? selectedPaths : [];

  useEffect(() => {
    if (selectionEnabled) return;
    setSelectedPaths([]);
    anchorKey.current = null;
  }, [selectionEnabled]);

  const clear = () => {
    setSelectedPaths([]);
    anchorKey.current = null;
  };

  const selectAll = () => {
    const keys = orderedRows.map((row) => rowKey(row));
    setSelectedPaths(keys);
    anchorKey.current = keys[0] ?? null;
  };

  const extendSelectionTo = (key: string, fromKey?: string) => {
    if (!selectionEnabled) return;
    const keys = orderedRows.map((row) => rowKey(row));
    const end = keys.indexOf(key);
    if (end < 0) return;
    const anchor =
      anchorKey.current && keys.includes(anchorKey.current)
        ? anchorKey.current
        : (selectedPaths[0] ?? fromKey ?? key);
    const start = keys.indexOf(anchor);
    if (start < 0) {
      anchorKey.current = key;
      setSelectedPaths([key]);
      return;
    }
    anchorKey.current = anchor;
    setSelectedPaths(keys.slice(Math.min(start, end), Math.max(start, end) + 1));
  };

  const closeDialog = () => setDialog(null);

  const openRow = (row: BaseRow, event?: ReactMouseEvent) => {
    if (selectionEnabled && event && (event.metaKey || event.ctrlKey || event.shiftKey)) {
      event.preventDefault();
      const keys = orderedRows.map((item) => rowKey(item));
      const key = rowKey(row);
      if (event.shiftKey && anchorKey.current) {
        const start = keys.indexOf(anchorKey.current);
        const end = keys.indexOf(key);
        if (start >= 0 && end >= 0) {
          setSelectedPaths(keys.slice(Math.min(start, end), Math.max(start, end) + 1));
          return;
        }
      }
      anchorKey.current = key;
      setSelectedPaths((current) =>
        current.includes(key)
          ? current.filter((item) => item !== key)
          : [...current, key],
      );
      return;
    }
    if (selectionEnabled) {
      clear();
    }
    openPath(row.is_folder ? folderUriFor(row.path) : row.path, event);
  };

  const moveToFolder = async (sourceKeys: string[], folderPath: string) => {
    try {
      const moved = await moveEntriesToFolder(
        sourceKeys.map((key) => pathForRowKey(rows, key)),
        folderPath,
      );
      clear();
      if (!moved) return;
      await services.refreshVaultTree?.();
      await refresh();
    } catch (error) {
      onError(String(error));
    }
  };

  const executeDeletePaths = async (keys: string[]) => {
    try {
      await trashPaths(keys.map((key) => pathForRowKey(rows, key)));
      clear();
      await services.refreshVaultTree?.();
      await refresh();
    } catch (error) {
      onError(String(error));
    }
  };

  const deleteSelected = async () => {
    if (!selectionEnabled || !selectedPaths.length) return;
    const nonEmptyFolders = rows.filter(
      (row) =>
        selectedPaths.includes(rowKey(row)) &&
        row.is_folder &&
        (row.child_count ?? 0) > 0,
    );
    if (nonEmptyFolders.length > 0) {
      const singleFolder = selectedPaths.length === 1 ? nonEmptyFolders[0] : undefined;
      setDialog({
        kind: "confirm-delete",
        title: singleFolder
          ? `Delete “${basename(singleFolder.path)}”?`
          : `Delete ${selectedPaths.length} selected items?`,
        description: singleFolder
          ? "This folder is not empty. Deleting it will also delete all of its contents."
          : "This selection includes non-empty folders. Deleting them will also delete all of their contents.",
        paths: [...selectedPaths],
      });
      return;
    }
    await executeDeletePaths(selectedPaths);
  };

  const rename = (row: BaseRow) => {
    const current =
      row.is_folder || !isMarkdownPath(row.path)
        ? basename(row.path)
        : basenameWithoutMd(row.path);
    setDialog({
      kind: "rename",
      row,
      currentName: current,
      value: current,
    });
  };

  const setRenameValue = (value: string) => {
    setDialog((current) =>
      current?.kind === "rename" ? { ...current, value } : current,
    );
  };

  const submitRename = async () => {
    if (dialog?.kind !== "rename") return;
    const { row, currentName, value } = dialog;
    setDialog(null);
    const next = value.trim();
    if (!next || next === currentName) return;
    try {
      if (!row.is_folder && isMarkdownPath(row.path) && !isBasePath(row.path)) {
        if (row.path === tab.path) {
          await services.renameNote({ ...tab, path: row.path }, next);
        } else {
          await queries.rename_note({ path: row.path, new_name: next }).then(expectSuccess);
        }
      } else {
        await queries.rename_path({ path: row.path, new_name: next }).then(expectSuccess);
      }
      await services.refreshVaultTree?.();
      await refresh();
    } catch (error) {
      onError(String(error));
    }
  };

  const deleteRow = async (row: BaseRow) => {
    if (row.is_folder && (row.child_count ?? 0) > 0) {
      setDialog({
        kind: "confirm-delete",
        title: `Delete “${basename(row.path)}”?`,
        description:
          "This folder is not empty. Deleting it will also delete all of its contents.",
        paths: [row.path],
        singleRow: row,
      });
      return;
    }
    try {
      await deleteEntry(row.path);
    } catch (error) {
      onError(String(error));
    }
  };

  const confirmDelete = async () => {
    if (dialog?.kind !== "confirm-delete") return;
    const { paths, singleRow } = dialog;
    setDialog(null);
    if (singleRow) {
      try {
        await deleteEntry(singleRow.path);
      } catch (error) {
        onError(String(error));
      }
      return;
    }
    await executeDeletePaths(paths);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!selectionEnabled || dialog !== null) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target?.isContentEditable || target?.matches("input, textarea, select")) return;
    if (event.key === "Escape" && selectedPaths.length > 0) {
      event.preventDefault();
      clear();
    } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "a") {
      event.preventDefault();
      selectAll();
    } else if (event.key === "F2" && selectedPaths.length === 1) {
      const row = rows.find((item) => rowKey(item) === selectedPaths[0]);
      if (row) {
        event.preventDefault();
        rename(row);
      }
    } else if ((event.key === "Delete" || event.key === "Backspace") && selectedPaths.length > 0) {
      event.preventDefault();
      void deleteSelected();
    }
  };

  return {
    selectedPaths: effectiveSelectedPaths,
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
