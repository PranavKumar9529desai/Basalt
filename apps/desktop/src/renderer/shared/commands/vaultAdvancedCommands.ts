import { getLiveEndpoints } from "../session/liveEndpoints";
import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands/pure";
import { expectSuccess } from "@workspace/platform";
import {
  basename,
  basaltNoteUri,
  dirname,
  extensionOf,
  isMarkdownPath,
  joinPath,
  pathWithoutExt,
} from "@workspace/utils/pure";
import { getVaultPresentation } from "../app/vaultPresentation";
import { absoluteVaultPath } from "../actions/absoluteVaultPath";
import { getAppRuntime } from "../actions/appRuntimeRef";
import { openNote } from "../actions/workspaceActions";
import { getActiveNote } from "../hooks/useActiveNote";
import { getActiveClipboard } from "../actions/activeServices";
import {
  hasActiveNote,
  hasActiveNoteAndVault,
  hasVault,
  withActiveNote,
} from "./commandGuards";
import { nextFreeName } from "./naming";

function endpoints() {
  return getAppRuntime()?.app.endpoints ?? getLiveEndpoints();
}

function notePaths(): string[] {
  return getVaultPresentation()
    .vaultTree.store.getState()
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
  const { treeIndex } = getVaultPresentation().vaultTree.store.getState();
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
      const content = await endpoints()
        .queries.read_file({ path: note.path })
        .then(expectSuccess);
      const path = duplicatePathOf(note.path);
      // `save_note` is the write choke point: self-write marker, atomic disk
      // write, vault index and search update, then rollback on failure.
      await endpoints().queries.save_note({ path, content }).then(expectSuccess);
      await getVaultPresentation().vaultTree.refresh.refresh();
      await openNote(path, { mode: "tab" });
    },
  );
}

async function revealActiveNoteInFolder(): Promise<void> {
  await withActiveNote(
    "[vaultAdvancedCommands] reveal in folder failed:",
    async (note) => {
      expectSuccess(
        await endpoints().hostCommands.host_reveal_in_folder({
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
        await endpoints().hostCommands.host_open_path({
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
  await getActiveClipboard()?.writeText(basaltNoteUri(note.path));
}

export function vaultAdvancedCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("file:duplicate", {
      available: hasActiveNote,
      action: () => void duplicateActiveNote(),
    }),
    commandDeclaration("file:reveal-in-system", {
      available: hasActiveNoteAndVault,
      action: () => void revealActiveNoteInFolder(),
    }),
    commandDeclaration("file:open-in-default-app", {
      available: hasActiveNoteAndVault,
      action: () => void openActiveNoteInSystem(),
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
