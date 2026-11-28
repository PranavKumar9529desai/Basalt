import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { invoke } from "@workspace/platform";
import {
  basename,
  basaltNoteUri,
  dirname,
  extensionOf,
  isMarkdownPath,
  joinPath,
  pathWithoutExt,
} from "@workspace/utils";
import { refreshVaultTree, useVaultTreeStore } from "../../features/vault";
import { absoluteVaultPath } from "../actions/absoluteVaultPath";
import { openNote } from "../actions/workspaceActions";
import { getActiveNote } from "../hooks/useActiveNote";
import { clipboardService } from "../services/clipboardService";
import {
  hasActiveNote,
  hasActiveNoteAndVault,
  hasVault,
  withActiveNote,
} from "./commandGuards";
import { nextFreeName } from "./naming";

function notePaths(): string[] {
  return useVaultTreeStore
    .getState()
    .treeNodes.filter((node) => node.kind === "file" && isMarkdownPath(node.path))
    .map((node) => node.path);
}

function hasNotes(): boolean {
  return notePaths().length > 0;
}

function duplicatePathOf(source: string): string {
  const parent = dirname(source);
  const fileName = basename(source);
  const extension = extensionOf(fileName);
  const stem = pathWithoutExt(fileName);
  const suffix = extension ? `.${extension}` : "";
  const at = (name: string) => joinPath(parent, name);
  const { treeIndex } = useVaultTreeStore.getState();
  const candidate = nextFreeName(
    stem,
    (name) => treeIndex.isKnownPath(at(`${name}${suffix}`)),
    1,
  );
  return at(`${candidate}${suffix}`);
}

async function duplicateActiveNote(): Promise<void> {
  await withActiveNote(
    "[vaultAdvancedCommands] duplicate failed:",
    async (note) => {
      if (!isMarkdownPath(note.path)) return;
      const content = await invoke<string>("read_file", { path: note.path });
      const path = duplicatePathOf(note.path);
      await invoke("save_note", { path, content });
      await refreshVaultTree();
      await openNote(path, { mode: "tab" });
    },
  );
}

async function invokeActiveNoteHost(
  endpoint: "host_reveal_in_folder" | "host_open_path",
): Promise<void> {
  await withActiveNote(
    `[vaultAdvancedCommands] ${endpoint} failed:`,
    async (note) => {
      await invoke(endpoint, { path: absoluteVaultPath(note.path) });
    },
  );
}

async function openRandomNote(): Promise<void> {
  const paths = notePaths();
  if (paths.length === 0) return;
  const chosen = paths[Math.floor(Math.random() * paths.length)];
  if (!chosen) return;
  await openNote(chosen);
}

async function copyBasaltUri(): Promise<void> {
  const note = getActiveNote();
  if (!note) return;
  await clipboardService.writeText(basaltNoteUri(note.path));
}

export function vaultAdvancedCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("file:duplicate", {
      available: hasActiveNote,
      action: () => void duplicateActiveNote(),
    }),
    commandDeclaration("file:reveal-in-system", {
      available: hasActiveNoteAndVault,
      action: () => void invokeActiveNoteHost("host_reveal_in_folder"),
    }),
    commandDeclaration("file:open-in-default-app", {
      available: hasActiveNoteAndVault,
      action: () => void invokeActiveNoteHost("host_open_path"),
    }),
    commandDeclaration("file:open-random-note", {
      available: () => hasVault() && hasNotes(),
      action: () => void openRandomNote(),
    }),
    commandDeclaration("file:copy-basalt-uri", {
      available: hasActiveNote,
      action: () => void copyBasaltUri(),
    }),
  ];
}
