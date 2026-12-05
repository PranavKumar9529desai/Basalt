import { useCallback } from "react";
import { expectSuccess, queries } from "@workspace/platform";
import { basename, folderPathFromUri, isFolderUri, joinPath } from "@workspace/utils";
import { useViewServices, type ViewServices } from "@workspace/views";
import { useNoteActions } from "./useNoteActions";

type FolderBasePatchInput = Omit<Parameters<typeof queries.patch_folder_base>[0], "path">;

export async function createUntitledNoteInFolder(
  targetFolder: string,
  services: Pick<ViewServices, "refreshVaultTree" | "openNote">,
  refresh: () => Promise<void>,
) {
  const created = await queries
    .create_untitled_note({ parent: targetFolder || null })
    .then(expectSuccess);
  await services.refreshVaultTree?.();
  await refresh();
  void services.openNote(created.path, { mode: "current" });
  return created;
}

/** Vault mutations and `WorkspaceDb` persistence scoped to a `folder base`. */
export function useFolderBaseActions(
  tabId: string,
  path: string,
  refresh: () => Promise<void>,
) {
  const services = useViewServices();
  const { openNote } = useNoteActions();
  const parentFolder = isFolderUri(path) ? folderPathFromUri(path) : "";

  const createNoteInFolder = useCallback(
    async (targetFolder = parentFolder) => {
      const created = await queries
        .create_untitled_note({ parent: targetFolder || null })
        .then(expectSuccess);
      await services.refreshVaultTree?.();
      await refresh();
      openNote(created.path, "current");
      return created;
    },
    [parentFolder, services, refresh, openNote],
  );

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

  const duplicateEntry = useCallback(
    async (entryPath: string) => {
      await queries.duplicate_file({ path: entryPath }).then(expectSuccess);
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

  const patchFolderBase = useCallback(
    (patch: FolderBasePatchInput) =>
      queries
        .patch_folder_base({ path: parentFolder, ...patch })
        .then(expectSuccess),
    [parentFolder],
  );

  const resetFolderBase = useCallback(async () => {
    await queries.reset_folder_base({ path: parentFolder }).then(expectSuccess);
    await refresh();
  }, [parentFolder, refresh]);

  const saveFolderAsBase = useCallback(async () => {
    const saved = await queries
      .save_folder_as_base({ path: parentFolder })
      .then(expectSuccess);
    await services.refreshVaultTree?.();
    await refresh();
    return saved;
  }, [parentFolder, services, refresh]);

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
    duplicateEntry,
    moveToFolder,
    patchFolderBase,
    resetFolderBase,
    saveFolderAsBase,
    navigateFolder,
  };
}
