/**
 * Boot-safe runtime entry (ADR-0150): pure editor controller registry
 * wrapper and activation. React views, stores, and editor vendors stay behind
 * the lazy `index.ts` entry.
 */
import {
  createEditorRuntimeController,
  type EditorRuntimeController,
} from "./lib/editorRuntime";

export {
  createCommandPaletteStore,
  createEditorStatusStore,
  createLightboxStore,
  createRenameSignalStore,
  createTableCursorStore,
  type CommandPaletteState,
  type CommandPaletteStore,
  type EditorStatusState,
  type EditorStatusStore,
  type LightboxState,
  type LightboxStore,
  type RenameSignalState,
  type RenameSignalStore,
  type TableCursorState,
  type TableCursorStore,
} from "./store";

export { createNoteIOCache, type NoteIOCache } from "./lib/noteIOCache";
export { EditorPaneStatus } from "./lib/controller/paneStatus";
export {
  createPasteAsPickerStore,
  installPasteAsPickerStore,
  type PasteAsPickerStore,
} from "./lib/pasteAsPicker";
export {
  createComposerOverlayStore,
  installComposerOverlayStore,
  type ComposerOverlayStore,
} from "./lib/composerOverlay";
export type { EditorRuntimeController } from "./lib/editorRuntime";

export interface EditorRuntimeActivation {
  readonly id: "editor";
  readonly name: "editor";
  readonly controller: EditorRuntimeController;
  reset(): void;
  dispose(): void;
}

export interface EditorRuntimeDescriptor {
  readonly id: "editor";
  readonly name: "editor";
  activate(): EditorRuntimeActivation;
}

export function activateEditorRuntime(): EditorRuntimeActivation {
  const controller = createEditorRuntimeController();
  return {
    id: "editor",
    name: "editor",
    controller,
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const editorRuntimeDescriptor: EditorRuntimeDescriptor = Object.freeze({
  id: "editor",
  name: "editor",
  activate: activateEditorRuntime,
});
