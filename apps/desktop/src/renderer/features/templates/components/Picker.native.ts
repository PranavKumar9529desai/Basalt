import { TemplatePickerController } from "../lib/pickerController";
import type { TemplatesPresentation } from "../store";

export interface TemplatePickerHandle {
  destroy(): void;
}

export interface MountTemplatePickerOptions {
  presentation: TemplatesPresentation;
}

export function mountTemplatePicker(
  options: MountTemplatePickerOptions,
): TemplatePickerHandle {
  const presentation = options.presentation;
  const store = presentation.picker;
  let controller: TemplatePickerController | null = null;
  let destroyQueued = false;
  let destroyed = false;

  const createController = (): void => {
    if (destroyed || controller) return;
    destroyQueued = false;
    controller = new TemplatePickerController(presentation);
  };

  const destroyController = (): void => {
    const current = controller;
    controller = null;
    current?.destroy();
  };

  const sync = (): void => {
    if (destroyed) return;
    if (store.getState().isOpen) {
      createController();
      return;
    }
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
