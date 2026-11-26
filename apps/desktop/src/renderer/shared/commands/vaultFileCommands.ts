import {
  commandService,
  type CommandPaletteOption,
  type CommandPaletteStep,
} from "@workspace/commands";
import { invoke } from "@workspace/platform";
import { basename, dirname, normalizePath, type LeafMode } from "@workspace/ui";
import { resolveIcon } from "@workspace/ui/components/icons";
import { createElement } from "react";
import {
  editorControllerRegistry,
} from "../../features/editor";
import {
  refreshVaultTree,
  useVaultTreeStore,
  type CreateNoteResult,
} from "../../features/vault";
import { useTabsStore } from "../../features/tabs";
import { openNote, revealFolder } from "../actions/workspaceActions";
import { appEventBridge } from "../events";
import { getActiveNote } from "../hooks/useActiveNote";
import { clipboardService } from "../services/clipboardService";

const ROOT_FOLDER_ID = "__vault_root__";

function hasActiveNote(): boolean {
  return getActiveNote() !== null;
}

function hasVault(): boolean {
  return Boolean(appEventBridge.sessionVaultPath);
}

function activeParent(): string {
  return dirname(getActiveNote()?.path ?? "");
}

async function createNote(mode: LeafMode): Promise<void> {
  const note = getActiveNote();
  if (!note) return;
  const parent = dirname(note.path);
  try {
    const result = await invoke<CreateNoteResult>("create_untitled_note", {
      parent: parent || null,
    });
    if (!result) return;
    await refreshVaultTree();
    await openNote(result.path, { mode, renameOnOpen: true });
  } catch (err) {
    console.error("[vaultFileCommands] create_untitled_note failed:", err);
  }
}

async function createFolder(): Promise<void> {
  const parent = activeParent();
  const pathOf = (name: string) => (parent ? `${parent}/${name}` : name);
  const existing = new Set(
    useVaultTreeStore
      .getState()
      .treeNodes.filter((node) => node.kind === "folder")
      .map((node) => node.path),
  );
  let name = "New folder";
  let suffix = 2;
  while (existing.has(pathOf(name))) {
    name = `New folder ${suffix}`;
    suffix += 1;
  }
  try {
    await invoke("create_folder", { name, parent: parent || null });
    await refreshVaultTree();
    useVaultTreeStore.getState().openFolder(pathOf(name));
  } catch (err) {
    console.error("[vaultFileCommands] create_folder failed:", err);
  }
}

async function moveActiveNote(destination: string): Promise<void> {
  const note = getActiveNote();
  if (!note) return;
  const source = note.path;
  const newPath = destination
    ? normalizePath(`${destination}/${basename(source)}`)
    : basename(source);
  if (newPath === source) return;
  try {
    await invoke("move_paths", {
      sourcePaths: [source],
      destinationPath: destination,
    });
    await refreshVaultTree();

    const state = useTabsStore.getState();
    const moves: Array<{ from: string; to: string }> = [];
    for (const tab of Object.values(state.tabs)) {
      if (tab.path === source || tab.path.startsWith(`${source}/`)) {
        const suffix = tab.path.slice(source.length);
        const movedTo = `${basename(source)}${suffix}`;
        moves.push({
          from: tab.path,
          to: destination ? normalizePath(`${destination}/${movedTo}`) : movedTo,
        });
      }
    }
    if (moves.length > 0) {
      editorControllerRegistry.rekeyPaths(moves);
      useTabsStore.getState().updateTabPaths(moves);
    }
  } catch (err) {
    console.error("[vaultFileCommands] move_paths failed:", err);
  }
}

function folderOption(id: string, name: string): CommandPaletteOption {
  const Icon = resolveIcon("folder");
  return {
    id,
    name,
    category: "Folder",
    icon: Icon ? createElement(Icon, { size: 16 }) : undefined,
    onSelect: () => void moveActiveNote(id === ROOT_FOLDER_ID ? "" : id),
  };
}

function createMoveFolderStep(): CommandPaletteStep {
  return {
    id: "file:move-to-folder-pick",
    title: "Move note to folder",
    placeholder: "Select a destination folder...",
    emptyText: "No folders found.",
    loadItems: () => {
      const currentFolder = dirname(getActiveNote()?.path ?? "");
      const options: CommandPaletteOption[] = [
        folderOption(ROOT_FOLDER_ID, "Vault root"),
      ];
      for (const node of useVaultTreeStore.getState().treeNodes) {
        if (node.kind !== "folder" || node.path === currentFolder) continue;
        options.push(folderOption(node.path, node.path));
      }
      return options;
    },
  };
}

function revealActiveNote(): void {
  const note = getActiveNote();
  if (!note) return;
  useVaultTreeStore.getState().openFolder(dirname(note.path));
  revealFolder(note.path);
}

async function copyPath(absolute: boolean): Promise<void> {
  const note = getActiveNote();
  if (!note) return;
  const root = appEventBridge.sessionVaultPath;
  // normalizePath trims leading separators, which would turn an absolute
  // POSIX path into a relative one — join directly onto the canonical root.
  const normalizedRoot = root ? root.replace(/\\/g, "/").replace(/\/+$/, "") : "";
  const value =
    absolute && normalizedRoot
      ? `${normalizedRoot}/${normalizePath(note.path)}`
      : note.path;
  await clipboardService.writeText(value);
}

let registered = false;

/**
 * Registers vault/file palette commands. Idempotent, like the other shared
 * command modules — `app-shell/contributions.ts` is the only caller.
 */
export function registerVaultFileCommands(): void {
  if (registered) return;
  registered = true;

  commandService.registerCommand(
    "file:create-folder",
    () => void createFolder(),
    hasVault,
  );
  commandService.registerCommand(
    "file:create-note-in-folder",
    () => void createNote("current"),
    hasActiveNote,
  );
  commandService.registerCommand(
    "file:create-note-in-new-tab",
    () => void createNote("tab"),
    hasActiveNote,
  );
  commandService.registerCommand(
    "file:create-note-in-split",
    () => void createNote("split"),
    hasActiveNote,
  );
  commandService.registerCommand("file:move-to-folder", undefined, hasActiveNote);
  commandService.registerStepProvider("file:move-to-folder", createMoveFolderStep);
  commandService.registerCommand(
    "file:reveal-in-tree",
    revealActiveNote,
    hasActiveNote,
  );
  commandService.registerCommand(
    "file:copy-path",
    () => void copyPath(true),
    () => hasActiveNote() && hasVault(),
  );
  commandService.registerCommand(
    "file:copy-relative-path",
    () => void copyPath(false),
    hasActiveNote,
  );
}
