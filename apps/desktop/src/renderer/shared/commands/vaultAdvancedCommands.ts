import { commandService } from "@workspace/commands";
import { expectSuccess, hostCommands, queries } from "@workspace/platform";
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
    .treeNodes.filter(
      (node) => node.kind === "file" && isMarkdownPath(node.path),
    )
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
      // `read_file`/`save_note` are text-only: a binary/non-note tab is not a
      // safe source for a note copy.
      if (!isMarkdownPath(note.path)) return;
      const content = await queries
        .read_file({ path: note.path })
        .then(expectSuccess);
      const path = duplicatePathOf(note.path);
      // `save_note` is the write choke point: self-write marker, atomic disk
      // write, vault index and search update, then rollback on failure.
      await queries.save_note({ path, content }).then(expectSuccess);
      await refreshVaultTree();
      await openNote(path, { mode: "tab" });
    },
  );
}

async function revealActiveNoteInFolder(): Promise<void> {
  await withActiveNote(
    "[vaultAdvancedCommands] reveal in folder failed:",
    async (note) => {
      expectSuccess(
        await hostCommands.host_reveal_in_folder({
          path: absoluteVaultPath(note.path),
        }),
      );
    },
  );
}

async function openActiveNoteInSystem(): Promise<void> {
  await withActiveNote(
    "[vaultAdvancedCommands] open in default app failed:",
    async (note) => {
      expectSuccess(
        await hostCommands.host_open_path({
          path: absoluteVaultPath(note.path),
        }),
      );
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
    () => void revealActiveNoteInFolder(),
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
