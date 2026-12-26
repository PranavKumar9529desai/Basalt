import { getLiveEndpoints } from "../session/liveEndpoints";
import {
  commandDeclaration,
  type CommandDeclaration,
  type CommandPaletteOption,
  type CommandPaletteStep,
} from "@workspace/commands/pure";
import { expectSuccess } from "@workspace/platform";
import { basename, dirname, type LeafMode } from "@workspace/utils/pure";
import { joinPath } from "@workspace/utils/pure";
import { getVaultPresentation } from "../app/vaultPresentation";
import { absoluteVaultPath } from "../actions/absoluteVaultPath";
import { repointPaths } from "../actions/repointPaths";
import { openNote, revealFolder } from "../actions/workspaceActions";
import { getActiveNote } from "../hooks/useActiveNote";
import { getActiveClipboard } from "../actions/activeServices";
import {
  hasActiveNote,
  hasActiveNoteAndVault,
  hasVault,
  withActiveNote,
} from "./commandGuards";
import { nextFreeName } from "./naming";

async function refreshTree(): Promise<void> {
  await getVaultPresentation().vaultTree.refresh.refresh();
}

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
      const result = await getLiveEndpoints().queries
        .create_untitled_note({
          parent: dirname(note.path) || null,
        })
        .then(expectSuccess);
      if (!result) return;
      await getVaultPresentation().vaultTree.refresh.refresh();
      await openNote(result.path, { mode, renameOnOpen: true });
    },
  );
}

async function createFolder(): Promise<void> {
  const parent = activeParent();
  const at = (name: string) => joinPath(parent, name);
  const name = nextFreeName("New folder", (candidate) =>
    getVaultPresentation().vaultTree.store.getState().treeIndex.isKnownPath(at(candidate)),
  );
  try {
    await getLiveEndpoints().queries
      .create_folder({ name, parent: parent || null })
      .then(expectSuccess);
    await getVaultPresentation().vaultTree.refresh.refresh();
    getVaultPresentation().vaultTree.store.getState().openFolder(at(name));
  } catch (err) {
    console.error("[vaultFileCommands] create_folder failed:", err);
  }
}

async function moveActiveNote(destination: string): Promise<void> {
  await withActiveNote(
    "[vaultFileCommands] move_paths failed:",
    async (note) => {
      const source = note.path;
      const to = joinPath(destination, basename(source));
      if (to === source) return;
      await repointPaths(async () => {
        await getLiveEndpoints().queries
          .move_paths({
            source_paths: [source],
            destination_rel_path: destination || null,
          })
          .then(expectSuccess);
        return [{ from: source, to }];
      }, refreshTree);
    },
  );
}

function folderOption(id: string, name: string): CommandPaletteOption {
  return {
    id,
    name,
    category: "Folder",
    icon: "folder",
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
      for (const node of getVaultPresentation().vaultTree.store.getState().treeNodes) {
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
  await getActiveClipboard()?.writeText(value);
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
