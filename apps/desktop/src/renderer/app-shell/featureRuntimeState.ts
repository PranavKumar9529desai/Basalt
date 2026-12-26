import type { DisposableStore } from "@workspace/utils/pure";
import type { App } from "../shared/app";
import {
  EditorControllerRegistry,
  installEditorControllerRegistry,
} from "../features/editor";
import {
  createComposerOverlayStore,
  createPasteAsPickerStore,
  installComposerOverlayStore,
  installPasteAsPickerStore,
} from "../features/editor/runtime";
import {
  createCanvasFeatureState,
  installCanvasFeatureState,
} from "../features/canvas/runtime";
import {
  createDrawingFeatureState,
  installDrawingFeatureState,
} from "../features/drawing/runtime";
import {
  bindPluginHostClient,
  createPluginEventBus,
  installPluginEventBus,
  resetPluginClientState,
} from "../features/plugins";
import {
  createBasesFeatureState,
  installBasesFeatureState,
} from "../features/bases/runtime";
import {
  createTasksFeatureState,
  installTasksFeatureState,
} from "../features/tasks/runtime";

export interface RuntimeFeatureState {
  readonly editorControllers: EditorControllerRegistry;
  reset(): void;
}

/** Install the vault runtime's feature-owned stores/state and bind their
 * disposal + in-vault reset hooks to the runtime lifetime. */
export function installRuntimeFeatureState(
  disposables: DisposableStore,
): RuntimeFeatureState {
  const editorControllers = new EditorControllerRegistry();
  installEditorControllerRegistry(editorControllers);
  const pasteAsPickerStore = createPasteAsPickerStore();
  const composerOverlayStore = createComposerOverlayStore();
  installPasteAsPickerStore(pasteAsPickerStore);
  installComposerOverlayStore(composerOverlayStore);
  disposables.add(() => {
    installEditorControllerRegistry(null);
    editorControllers.clear();
    installPasteAsPickerStore(null);
    installComposerOverlayStore(null);
    pasteAsPickerStore.dispose();
    composerOverlayStore.dispose();
  });
  const canvasState = createCanvasFeatureState();
  installCanvasFeatureState(canvasState);
  disposables.add(() => {
    installCanvasFeatureState(null);
    canvasState.dispose();
  });
  const drawingState = createDrawingFeatureState();
  installDrawingFeatureState(drawingState);
  disposables.add(() => {
    installDrawingFeatureState(null);
    drawingState.dispose();
  });
  const basesState = createBasesFeatureState();
  installBasesFeatureState(basesState);
  disposables.add(() => {
    installBasesFeatureState(null);
    basesState.dispose();
  });
  const tasksState = createTasksFeatureState();
  installTasksFeatureState(tasksState);
  disposables.add(() => {
    installTasksFeatureState(null);
    tasksState.dispose();
  });
  return {
    editorControllers,
    reset(): void {
      pasteAsPickerStore.reset();
      composerOverlayStore.reset();
      canvasState.reset();
      drawingState.reset();
      basesState.reset();
      tasksState.reset();
    },
  };
}

/** Bind the active App's plugin host client and clear its renderer-global
 * plugin bindings/broker handlers when the vault runtime disposes. */
export function bindRuntimePluginState(
  app: App,
  disposables: DisposableStore,
): void {
  const eventBus = createPluginEventBus();
  installPluginEventBus(eventBus);
  const unbindPluginHostClient = bindPluginHostClient(app.plugins);
  disposables.add(() => {
    unbindPluginHostClient();
    resetPluginClientState();
    eventBus.clear();
    installPluginEventBus(null);
  });
}
