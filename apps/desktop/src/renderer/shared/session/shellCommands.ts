import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands/pure";
import type { IDisposable } from "@workspace/utils/pure";
import { getVaultPresentation } from "../app/vaultPresentation";
import { getActiveBasaltHost } from "./hostRef";
import {
  createUntitledLeaf,
  openNote,
  requestDeleteActiveOrSelected,
} from "../actions/workspaceActions";
import {
  navigatePeriodicNote,
  openPeriodicNoteAt,
} from "../hooks/usePeriodicNotes";
import type { ContributionHost } from "../services/ContributionHost";
import { featureOwner } from "../services/contributionHostInstance";

export function shellCommandDeclarations(): CommandDeclaration[] {
  const openToday = () =>
    void openPeriodicNoteAt("daily", new Date(), openNote);

  return [
    commandDeclaration("dailies:open-today", {
      available: () => true,
      action: openToday,
    }),
    commandDeclaration("calendar:open-today", {
      available: () => true,
      action: openToday,
    }),
    commandDeclaration("periodic:open-weekly", {
      available: () => true,
      action: () => void openPeriodicNoteAt("weekly", new Date(), openNote),
    }),
    commandDeclaration("periodic:open-monthly", {
      available: () => true,
      action: () => void openPeriodicNoteAt("monthly", new Date(), openNote),
    }),
    commandDeclaration("periodic:open-quarterly", {
      available: () => true,
      action: () => void openPeriodicNoteAt("quarterly", new Date(), openNote),
    }),
    commandDeclaration("periodic:open-yearly", {
      available: () => true,
      action: () => void openPeriodicNoteAt("yearly", new Date(), openNote),
    }),
    commandDeclaration("periodic:next-note", {
      available: () => true,
      action: () =>
        void navigatePeriodicNote(
          1,
          openNote,
          getVaultPresentation().vaultTree.store.getState().treeNodes,
        ),
    }),
    commandDeclaration("periodic:prev-note", {
      available: () => true,
      action: () =>
        void navigatePeriodicNote(
          -1,
          openNote,
          getVaultPresentation().vaultTree.store.getState().treeNodes,
        ),
    }),
    commandDeclaration("app:new-file", {
      available: () => true,
      defaultKeybinding: "CmdOrCtrl+N",
      action: () => void createUntitledLeaf("note"),
    }),
    commandDeclaration("app:new-canvas", {
      available: () => true,
      action: () => void createUntitledLeaf("canvas"),
    }),
    commandDeclaration("app:new-drawing", {
      available: () => true,
      defaultKeybinding: "CmdOrCtrl+Shift+D",
      action: () => void createUntitledLeaf("drawing"),
    }),
    commandDeclaration("kanban:create-board", {
      available: () => true,
      action: () => void createUntitledLeaf("kanban"),
    }),
    commandDeclaration("calendar:new", {
      available: () => true,
      action: () => void createUntitledLeaf("calendar"),
    }),
    commandDeclaration("app:delete-file", {
      available: () => true,
      action: () => requestDeleteActiveOrSelected(),
    }),
    commandDeclaration("app:check-for-updates", {
      available: () => true,
      action: () => {
        void getActiveBasaltHost()?.updates?.checkNow();
      },
    }),
  ];
}

export function registerShellCommands(
  contributions: ContributionHost,
): IDisposable {
  return contributions.apply(featureOwner("shell"), {
    commands: shellCommandDeclarations(),
  });
}
