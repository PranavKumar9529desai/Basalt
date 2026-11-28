import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { findActiveMarkdownEditor, activeNoteTitle } from "@workspace/editor";
import { useExportStore } from "../store";

export function exportCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("export:note", {
      available: () => findActiveMarkdownEditor() !== null,
      action: () => {
        const view = findActiveMarkdownEditor();
        if (!view) return;
        useExportStore
          .getState()
          .open(view.state.doc.toString(), activeNoteTitle(view));
      },
      defaultKeybinding: "CmdOrCtrl+Shift+P",
    }),
  ];
}
