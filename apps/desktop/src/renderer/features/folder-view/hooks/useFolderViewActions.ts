import { useCallback } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import {
  folderPathFromUri,
  folderUriFor,
  isFolderUri,
  leafModeForEvent,
  type LeafMode,
} from "@workspace/utils";
import { expectSuccess } from "@workspace/platform";
import { type ViewServices, getViewEndpoints } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
import { moveEntriesToFolder } from "../lib/folderMove";
import type { FolderViewEntry } from "../types";

export async function createUntitledNoteInFolder(
  targetFolder: string,
  services: Pick<ViewServices, "refreshVaultTree" | "openNote">,
  refresh: () => Promise<void>,
) {
  const created = await getViewEndpoints().queries
    .create_untitled_note({ parent: targetFolder || null })
    .then(expectSuccess);
  await services.refreshVaultTree?.();
  await refresh();
  void services.openNote(created.path, { mode: "current" });
  return created;
}

function modeForEvent(event?: ReactMouseEvent | LeafMode): LeafMode {
  if (typeof event === "string") return event;
  if (event && "button" in event && event.button === 1) return "tab";
  if (event) {
    const native = "nativeEvent" in event ? event.nativeEvent : event;
    return leafModeForEvent(native as MouseEvent) ?? "current";
  }
  return "current";
}

/** Vault mutations (create/delete/duplicate/move) and in-place folder navigation. */
export function useFolderViewActions(
  tabId: string,
  tabPath: string,
  refresh: () => Promise<void>,
) {
  const services = useViewServices();
  const parentFolder = isFolderUri(tabPath) ? folderPathFromUri(tabPath) : "";

  const navigateFolder = useCallback(
    (folder: string, event?: ReactMouseEvent) => {
      const uri = isFolderUri(folder) ? folder : folderUriFor(folder);
      const mode = modeForEvent(event);
      if (mode === "current") {
        void services.openNote(uri, { mode: "current", sourceTabId: tabId });
      } else {
        void services.openNote(uri, { mode });
      }
    },
    [services, tabId],
  );

  const openEntry = useCallback(
    (
      entry: Pick<FolderViewEntry, "path" | "is_folder">,
      event?: ReactMouseEvent | LeafMode,
    ) => {
      if (entry.is_folder) {
        navigateFolder(entry.path, event as ReactMouseEvent | undefined);
        return;
      }
      const mode = modeForEvent(event as ReactMouseEvent | undefined);
      void services.openNote(
        entry.path,
        mode === "current" ? { mode, sourceTabId: tabId } : { mode },
      );
    },
    [navigateFolder, services, tabId],
  );

  const openTarget = useCallback(
    (target: string, mode: LeafMode) => {
      void services.openNote(
        target,
        mode === "current" ? { mode, sourceTabId: tabId } : { mode },
      );
    },
    [services, tabId],
  );

  const createNoteInFolder = useCallback(
    async (targetFolder = parentFolder) => {
      const created = await getViewEndpoints().queries
        .create_untitled_note({ parent: targetFolder || null })
        .then(expectSuccess);
      await services.refreshVaultTree?.();
      await refresh();
      void services.openNote(created.path, {
        mode: "current",
        sourceTabId: tabId,
      });
      return created;
    },
    [parentFolder, refresh, services, tabId],
  );

  const createSubfolder = useCallback(
    async (name: string) => {
      const trimmed = name.trim() || "Untitled folder";
      await (services.endpoints ?? getViewEndpoints()).queries
        .create_folder({ name: trimmed, parent: parentFolder || null })
        .then(expectSuccess);
      await services.refreshVaultTree?.();
      await refresh();
    },
    [parentFolder, refresh, services],
  );

  const deleteEntry = useCallback(
    async (entryPath: string) => {
      await (services.endpoints ?? getViewEndpoints()).hostCommands
        .host_trash_paths({ paths: [entryPath] })
        .then(expectSuccess);
      await services.refreshVaultTree?.();
      await refresh();
    },
    [refresh, services],
  );

  const duplicateEntry = useCallback(
    async (entryPath: string) => {
      await (services.endpoints ?? getViewEndpoints()).queries
        .duplicate_file({ path: entryPath })
        .then(expectSuccess);
      await services.refreshVaultTree?.();
      await refresh();
    },
    [refresh, services],
  );

  const moveToFolder = useCallback(
    async (sourcePath: string, targetFolderPath: string) => {
      const moved = await moveEntriesToFolder(
        [sourcePath],
        targetFolderPath,
        services.runPathMove,
      );
      if (!moved) return;
      await refresh();
    },
    [refresh, services],
  );

  return {
    parentFolder,
    navigateFolder,
    openEntry,
    openTarget,
    createNoteInFolder,
    createSubfolder,
    deleteEntry,
    duplicateEntry,
    moveToFolder,
  };
}
