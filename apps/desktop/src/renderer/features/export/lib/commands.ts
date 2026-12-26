import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { findActiveMarkdownEditor, activeNoteTitle } from "@workspace/editor";
import type { ExportStore } from "../store";

export interface ExportCommandOptions {
  getActivePath?: () => string | null;
  getStore: () => ExportStore;
}

export function exportCommandDeclarations(
  options: ExportCommandOptions,
): CommandDeclaration[] {
  const getActivePath = options.getActivePath ?? (() => null);
  return [
    commandDeclaration("export:note", {
      available: () => findActiveMarkdownEditor() !== null,
      action: () => {
        const view = findActiveMarkdownEditor();
        if (!view) return;
        options
          .getStore()
          .getState()
          .open(
            view.state.doc.toString(),
            activeNoteTitle(view),
            getActivePath(),
          );
      },
      defaultKeybinding: "CmdOrCtrl+Shift+P",
    }),
  ];
}
