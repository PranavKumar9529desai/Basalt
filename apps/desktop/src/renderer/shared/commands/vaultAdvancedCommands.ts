import { commandService } from "@workspace/commands";
import { invoke } from "@workspace/platform";
import {
  basename,
  dirname,
  extensionOf,
  isMarkdownPath,
  pathWithoutExt,
} from "@workspace/ui";
import { basaltNoteUri, joinPath } from "@workspace/utils";
import { refreshVaultTree, useVaultTreeStore } from "../../features/vault";
import { absoluteVaultPath } from "../actions/absoluteVaultPath";
import { openNote } from "../actions/workspaceActions";
import { getActiveNote } from "../hooks/useActiveNote";
import { clipboardService } from "../services/clipboardService";
import {
  hasActiveNote,
  hasActiveNoteAndVault,
  hasVault,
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

/** Next free copy name beside the source, e.g. `Alpha 1.md`. */
function duplicatePathOf(source: string): string {
  const parent = dirname(source);
  const fileName = basename(source);
  const extension = extensionOf(fileName);
  const stem = pathWithoutExt(fileName);
  const copyName = (n: number) =>
    `${stem} ${n}${extension ? `.${extension}` : ""}`;
  const existing = new Set(
    useVaultTreeStore.getState().treeNodes.map((node) => node.path),
  );
  const at = (name: string) => joinPath(parent, name);
  const candidate = nextFreeName(copyName(1), (name) => existing.has(at(name)));
  return at(candidate);
}

async function duplicateActiveNote(): Promise<void> {
  const note = getActiveNote();
  if (!note) return;
  try {
    const content = await invoke<string>("read_file", { path: note.path });
    const path = duplicatePathOf(note.path);
    // `save_note` is the write choke point: self-write marker, atomic disk
    // write, vault index and search update, then rollback on failure.
    await invoke("save_note", { path, content });
    await refreshVaultTree();
    await openNote(path, { mode: "tab" });
  } catch (err) {
    console.error("[vaultAdvancedCommands] duplicate failed:", err);
  }
}

async function revealActiveNoteInSystem(): Promise<void> {
  const note = getActiveNote();
  if (!note) return;
  try {
    await invoke("host_reveal_in_folder", {
      path: absoluteVaultPath(note.path),
    });
  } catch (err) {
    console.error("[vaultAdvancedCommands] host_reveal_in_folder failed:", err);
  }
}

async function openActiveNoteInSystem(): Promise<void> {
  const note = getActiveNote();
  if (!note) return;
  try {
    await invoke("host_open_path", { path: absoluteVaultPath(note.path) });
  } catch (err) {
    console.error("[vaultAdvancedCommands] host_open_path failed:", err);
  }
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

let registered = false;

/** Registers the OS and advanced vault palette commands. Idempotent. */
export function registerVaultAdvancedCommands(): void {
  if (registered) return;
  registered = true;

  commandService.registerCommand(
    "file:duplicate",
    () => void duplicateActiveNote(),
    hasActiveNote,
  );
  commandService.registerCommand(
    "file:reveal-in-system",
    () => void revealActiveNoteInSystem(),
    hasActiveNoteAndVault,
  );
  commandService.registerCommand(
    "file:open-in-default-app",
    () => void openActiveNoteInSystem(),
    hasActiveNoteAndVault,
  );
  commandService.registerCommand(
    "file:open-random-note",
    () => void openRandomNote(),
    () => hasVault() && hasNotes(),
  );
  commandService.registerCommand(
    "file:copy-basalt-uri",
    () => void copyBasaltUri(),
    hasActiveNote,
  );
}
