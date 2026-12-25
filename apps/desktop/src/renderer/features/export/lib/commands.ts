import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { findActiveMarkdownEditor, activeNoteTitle } from "@workspace/editor";
import { useExportStore } from "../store";

export interface ExportCommandOptions {
  getActivePath?: () => string | null;
}

export function exportCommandDeclarations(
  options: ExportCommandOptions = {},
): CommandDeclaration[] {
  const getActivePath = options.getActivePath ?? (() => null);
  return [
    commandDeclaration("export:note", {
      available: () => findActiveMarkdownEditor() !== null,
      action: () => {
        const view = findActiveMarkdownEditor();
        if (!view) return;
        useExportStore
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
