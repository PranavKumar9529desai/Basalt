import {
  ContextKey,
  type KeybindingService,
} from "@workspace/keybindings/pure";

import { TemplatePickerController } from "../lib/pickerController";
import type { TemplatesPresentation } from "../store";

export interface TemplatePickerHandle {
  destroy(): void;
}

export interface MountTemplatePickerOptions {
  keymap?: KeybindingService;
  presentation: TemplatesPresentation;
}

export function mountTemplatePicker(
  options: MountTemplatePickerOptions,
): TemplatePickerHandle {
  const keymap = options.keymap;
  const presentation = options.presentation;
  const store = presentation.picker;
  let controller: TemplatePickerController | null = null;
  let destroyQueued = false;
  let destroyed = false;
  let scope: ReturnType<KeybindingService["pushScope"]> | null = null;
  let scopeOff: (() => void) | null = null;
  let modalContextSet = false;

  const registerScope = (): void => {
    if (!keymap || scope) return;
    keymap.setContext(ContextKey.ModalOpen, true);
    modalContextSet = true;
    scope = keymap.pushScope(undefined, "TemplatePicker", true);
    scopeOff = scope.register("Escape", () => {
      store.getState().close();
      return true;
    });
  };

  const unregisterScope = (): void => {
    if (!keymap) return;
    scopeOff?.();
    scopeOff = null;
    if (scope) {
      keymap.popScope(scope);
      scope = null;
    }
    if (modalContextSet) {
      keymap.setContext(ContextKey.ModalOpen, false);
      modalContextSet = false;
    }
  };

  const createController = (): void => {
    if (destroyed || controller) return;
    destroyQueued = false;
    controller = new TemplatePickerController(presentation);
    registerScope();
  };

  const destroyController = (): void => {
    const current = controller;
    controller = null;
    unregisterScope();
    current?.destroy();
  };

  const sync = (): void => {
    if (destroyed) return;
    if (store.getState().isOpen) {
      createController();
      return;
    }
    unregisterScope();
    if (!controller || destroyQueued) return;
    destroyQueued = true;
    queueMicrotask(() => {
      if (destroyed || !destroyQueued) return;
      destroyQueued = false;
      if (!store.getState().isOpen) destroyController();
    });
  };

  const unsubscribe = store.subscribe(() => sync());
  sync();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      destroyQueued = false;
      unsubscribe();
      destroyController();
    },
  };
}
