import { useCallback } from "react";
import { expectSuccess, queries } from "@workspace/platform";
import { basename, folderPathFromUri, isFolderUri, joinPath } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import { useNoteActions } from "./useNoteActions";

/** Vault mutations scoped to a `folder base` (new note, new subfolder, delete row). */
export function useFolderBaseActions(
  tabId: string,
  path: string,
  refresh: () => Promise<void>,
) {
  const services = useViewServices();
  const { openNote } = useNoteActions();
  const parentFolder = isFolderUri(path) ? folderPathFromUri(path) : "";

  const createNoteInFolder = useCallback(async () => {
    const created = await queries
      .create_untitled_note({ parent: parentFolder || null })
      .then(expectSuccess);
    await services.refreshVaultTree?.();
    await refresh();
    openNote(created.path, "current");
    return created;
  }, [parentFolder, services, refresh, openNote]);

  const createSubfolder = useCallback(
    async (name: string) => {
      const trimmed = name.trim() || "Untitled folder";
      await queries
        .create_folder({ name: trimmed, parent: parentFolder || null })
        .then(expectSuccess);
      await services.refreshVaultTree?.();
      await refresh();
    },
    [parentFolder, services, refresh],
  );

  const deleteEntry = useCallback(
    async (entryPath: string) => {
      await queries.delete_file({ path: entryPath }).then(expectSuccess);
      await services.refreshVaultTree?.();
      await refresh();
    },
    [services, refresh],
  );

  const moveToFolder = useCallback(
    async (sourcePath: string, targetFolderPath: string) => {
      const nextPath = joinPath(targetFolderPath, basename(sourcePath));
      if (nextPath === sourcePath) return;
      await queries
        .move_paths({
          source_paths: [sourcePath],
          destination_rel_path: targetFolderPath || null,
        })
        .then(expectSuccess);
      await services.refreshVaultTree?.();
      await refresh();
    },
    [services, refresh],
  );

  const navigateFolder = useCallback(
    (folderUri: string, event?: React.MouseEvent) => {
      const mode =
        event && (event.metaKey || event.ctrlKey) ? "tab" : "current";
      if (mode === "current") {
        void services.openNote(folderUri, {
          mode: "current",
          sourceTabId: tabId,
        });
      } else {
        void services.openNote(folderUri, { mode: "tab" });
      }
    },
    [services, tabId],
  );

  return {
    createNoteInFolder,
    createSubfolder,
    deleteEntry,
    moveToFolder,
    navigateFolder,
  };
}
