import { expectSuccess, type EndpointTables } from "@workspace/platform";
import {
  folderPathFromUri,
  folderUriFor,
  isFolderUri,
  leafModeForEvent,
  type LeafMode,
} from "@workspace/utils";
import type { ViewServices } from "@workspace/app-api";
import { moveEntriesToFolder } from "./folderMove";
import type { FolderViewEntry } from "../types";

function requireEndpoints(services: ViewServices): EndpointTables {
  if (!services.endpoints) {
    throw new Error("folder-view actions require view service endpoints");
  }
  return services.endpoints;
}

export async function createUntitledNoteInFolder(
  targetFolder: string,
  services: Pick<ViewServices, "refreshVaultTree" | "openNote" | "endpoints">,
  refresh: () => Promise<void>,
) {
  if (!services.endpoints) {
    throw new Error("folder-view actions require view service endpoints");
  }
  const created = await services.endpoints.queries
    .create_untitled_note({ parent: targetFolder || null })
    .then(expectSuccess);
  await services.refreshVaultTree?.();
  await refresh();
  void services.openNote(created.path, { mode: "current" });
  return created;
}

export function modeForEvent(
  event?: MouseEvent | LeafMode,
): LeafMode {
  if (typeof event === "string") return event;
  if (!event) return "current";
  return leafModeForEvent(event) ?? "current";
}

export interface FolderViewActionsOptions {
  tabId: string;
  tabPath: string;
  refresh: () => Promise<void>;
  services?: ViewServices;
}

/** Vault mutations (create/delete/duplicate/move) and in-place folder navigation. */
export function createFolderViewActions({
  tabId,
  tabPath,
  refresh,
  services: initialServices,
}: FolderViewActionsOptions) {
  const services = initialServices;
  if (!services) {
    throw new Error("folder-view actions require view services");
  }
  const endpoints = () => requireEndpoints(services);
  const parentFolder = isFolderUri(tabPath)
    ? folderPathFromUri(tabPath)
    : "";

  const navigateFolder = (
    folder: string,
    event?: MouseEvent,
  ): void => {
    const uri = isFolderUri(folder) ? folder : folderUriFor(folder);
    const mode = modeForEvent(event);
    if (mode === "current") {
      void services.openNote(uri, { mode: "current", sourceTabId: tabId });
    } else {
      void services.openNote(uri, { mode });
    }
  };

  const openEntry = (
    entry: Pick<FolderViewEntry, "path" | "is_folder">,
    event?: MouseEvent | LeafMode,
  ): void => {
    if (entry.is_folder) {
      navigateFolder(entry.path, event as MouseEvent | undefined);
      return;
    }
    const mode = modeForEvent(event as MouseEvent | undefined);
    void services.openNote(
      entry.path,
      mode === "current" ? { mode, sourceTabId: tabId } : { mode },
    );
  };

  const openTarget = (
    target: string,
    mode: LeafMode,
  ): void => {
    void services.openNote(
      target,
      mode === "current" ? { mode, sourceTabId: tabId } : { mode },
    );
  };

  const createNoteInFolder = async (
    targetFolder = parentFolder,
  ) => {
    const created = await endpoints().queries
      .create_untitled_note({ parent: targetFolder || null })
      .then(expectSuccess);
    await services.refreshVaultTree?.();
    await refresh();
    void services.openNote(created.path, {
      mode: "current",
      sourceTabId: tabId,
    });
    return created;
  };

  const createSubfolder = async (name: string): Promise<void> => {
    const trimmed = name.trim() || "Untitled folder";
    await endpoints().queries
      .create_folder({ name: trimmed, parent: parentFolder || null })
      .then(expectSuccess);
    await services.refreshVaultTree?.();
    await refresh();
  };

  const deleteEntry = async (entryPath: string): Promise<void> => {
    await endpoints().hostCommands
      .host_trash_paths({ paths: [entryPath] })
      .then(expectSuccess);
    await services.refreshVaultTree?.();
    await refresh();
  };

  const duplicateEntry = async (entryPath: string): Promise<void> => {
    await endpoints().queries
      .duplicate_file({ path: entryPath })
      .then(expectSuccess);
    await services.refreshVaultTree?.();
    await refresh();
  };

  const moveToFolder = async (
    sourcePath: string,
    targetFolderPath: string,
  ): Promise<void> => {
    const moved = await moveEntriesToFolder(
      [sourcePath],
      targetFolderPath,
      services.runPathMove,
      endpoints().queries,
    );
    if (!moved) return;
    await refresh();
  };

  return {
    services,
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

export type FolderViewActions = ReturnType<typeof createFolderViewActions>;
