import { findActiveMarkdownEditor, activeNoteTitle } from "@workspace/editor";
import { useExportStore } from "../store";
import { commandService } from "@workspace/commands";





commandService.registerCommand("export:note", () => {
  const view = findActiveMarkdownEditor();
  if (!view) return;
  useExportStore.getState().open(
    view.state.doc.toString(),
    activeNoteTitle(view),
  );
});
