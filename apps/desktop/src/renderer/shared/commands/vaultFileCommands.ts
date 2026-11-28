import {
  commandDeclaration,
  type CommandDeclaration,
  type CommandPaletteOption,
  type CommandPaletteStep,
} from "@workspace/commands";
import { invoke } from "@workspace/platform";
import { basename, dirname, type LeafMode } from "@workspace/ui";
import { joinPath } from "@workspace/utils";
import { resolveIcon } from "@workspace/ui/components/icons";
import { createElement } from "react";
import { editorControllerRegistry } from "../../features/editor";
import {
  refreshVaultTree,
  useVaultTreeStore,
  type CreateNoteResult,
} from "../../features/vault";
import { useTabsStore } from "../../features/tabs";
import { absoluteVaultPath } from "../actions/absoluteVaultPath";
import { openNote, revealFolder } from "../actions/workspaceActions";
import { getActiveNote } from "../hooks/useActiveNote";
import { clipboardService } from "../services/clipboardService";
import {
  hasActiveNote,
  hasActiveNoteAndVault,
  hasVault,
  withActiveNote,
} from "./commandGuards";
import { nextFreeName } from "./naming";

const ROOT_FOLDER_ID = "__vault_root__" as const;

function isVaultRootFolder(id: string): boolean {
  return id === ROOT_FOLDER_ID;
}

function activeParent(): string {
  return dirname(getActiveNote()?.path ?? "");
}

async function createNote(mode: LeafMode): Promise<void> {
  await withActiveNote(
    "[vaultFileCommands] create_untitled_note failed:",
    async (note) => {
      const result = await invoke<CreateNoteResult>("create_untitled_note", {
        parent: dirname(note.path) || null,
      });
      if (!result) return;
      await refreshVaultTree();
      await openNote(result.path, { mode, renameOnOpen: true });
    },
  );
}

async function createFolder(): Promise<void> {
  const parent = activeParent();
  const at = (name: string) => joinPath(parent, name);
  const name = nextFreeName("New folder", (candidate) =>
    useVaultTreeStore.getState().treeIndex.isKnownPath(at(candidate)),
  );
  try {
    await invoke("create_folder", { name, parent: parent || null });
    await refreshVaultTree();
    useVaultTreeStore.getState().openFolder(at(name));
  } catch (err) {
    console.error("[vaultFileCommands] create_folder failed:", err);
  }
}

async function moveActiveNote(destination: string): Promise<void> {
  await withActiveNote("[vaultFileCommands] move_paths failed:", async (note) => {
    const source = note.path;
    const newPath = destination
      ? joinPath(destination, basename(source))
      : basename(source);
    if (newPath === source) return;
    await invoke("move_paths", {
      source_paths: [source],
      destination_rel_path: destination || null,
    });
    await refreshVaultTree();

    const state = useTabsStore.getState();
    const moves: Array<{ from: string; to: string }> = [];
    for (const tab of Object.values(state.tabs)) {
      if (tab.path === source) moves.push({ from: tab.path, to: newPath });
    }
    if (moves.length > 0) {
      editorControllerRegistry.rekeyPaths(moves);
      useTabsStore.getState().updateTabPaths(moves);
    }
  });
}

function folderOption(id: string, name: string): CommandPaletteOption {
  const Icon = resolveIcon("folder");
  return {
    id,
    name,
    category: "Folder",
    icon: Icon ? createElement(Icon, { size: 16 }) : undefined,
    onSelect: () => void moveActiveNote(isVaultRootFolder(id) ? "" : id),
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
  revealFolder(note.path);
}

async function copyPath(absolute: boolean): Promise<void> {
  const note = getActiveNote();
  if (!note) return;
  const value = absolute ? absoluteVaultPath(note.path) : note.path;
  await clipboardService.writeText(value);
}

export function vaultFileCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("file:create-folder", {
      available: hasVault,
      action: () => void createFolder(),
    }),
    commandDeclaration("file:create-note-in-folder", {
      available: hasActiveNote,
      action: () => void createNote("current"),
    }),
    commandDeclaration("file:create-note-in-new-tab", {
      available: hasActiveNote,
      action: () => void createNote("tab"),
    }),
    commandDeclaration("file:create-note-in-split", {
      available: hasActiveNote,
      action: () => void createNote("split"),
    }),
    commandDeclaration("file:move-to-folder", {
      available: hasActiveNote,
      action: () => {},
      paletteStep: createMoveFolderStep,
    }),
    commandDeclaration("file:reveal-in-tree", {
      available: hasActiveNote,
      action: revealActiveNote,
    }),
    commandDeclaration("file:copy-path", {
      available: hasActiveNoteAndVault,
      action: () => void copyPath(true),
    }),
    commandDeclaration("file:copy-relative-path", {
      available: hasActiveNote,
      action: () => void copyPath(false),
    }),
  ];
}
