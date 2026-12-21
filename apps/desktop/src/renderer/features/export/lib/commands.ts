import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { findActiveMarkdownEditor, activeNoteTitle } from "@workspace/editor";
import { getViewServices } from "@workspace/views";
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
          .open(
            view.state.doc.toString(),
            activeNoteTitle(view),
            getViewServices()?.getActiveNote?.()?.path ?? null,
          );
      },
      defaultKeybinding: "CmdOrCtrl+Shift+P",
    }),
  ];
}
