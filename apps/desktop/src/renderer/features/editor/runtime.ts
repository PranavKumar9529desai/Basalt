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
export {
  EditorControllerRegistry,
  getEditorControllerRegistry,
  installEditorControllerRegistry,
  setEditorControllerRegistryForTest,
} from "./lib/registry";
export { pluginRuntime } from "./lib/pluginRuntime";
export { EditorPaneStatus } from "./lib/controller/paneStatus";
export {
  createPasteAsPickerStore,
  dismissPasteAsPicker as dismissPasteAsPickerFromRuntime,
  getPendingPasteAs as getPendingPasteAsFromRuntime,
  installPasteAsPickerStore,
  subscribePasteAsPicker as subscribePasteAsPickerFromRuntime,
  visiblePasteWarnings as visiblePasteWarningsFromRuntime,
  type PasteAsPickerStore,
} from "./lib/pasteAsPicker";
export {
  createComposerOverlayStore,
  dismissComposerStep as dismissComposerStepFromRuntime,
  getComposerStep as getComposerStepFromRuntime,
  handleComposerStepKey as handleComposerStepKeyFromRuntime,
  installComposerOverlayStore,
  subscribeComposerStep as subscribeComposerStepFromRuntime,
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
