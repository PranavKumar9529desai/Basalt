/**
 * Boot-safe runtime entry (ADR-0150): pure template controllers, command
 * metadata, and activation. UI views, heavy editor insertion, and zustand
 * adapters remain behind the lazy `index.ts` entry.
 */
import {
  createTemplatesRuntimeController,
  type TemplatesRuntimeController,
  type TemplatesRuntimeDeps,
} from "./lib/templateRuntime";

export {
  createTemplatesPresentation,
  type TemplatePickerState,
  type TemplatePickerStore,
  type TemplateRecentsState,
  type TemplateRecentsStore,
  type TemplatesPresentation,
} from "./store";
export {
  createTemplateCommandDeclarations,
  createTemplatePaletteStep,
  type TemplateCommandPorts,
} from "./lib/templateCommands";
export {
  filterTemplates,
  rankTemplatesByRecents,
  type TemplatesRuntimeController,
  type TemplatesRuntimeDeps,
} from "./lib/templateRuntime";

export interface TemplatesRuntimeActivation {
  readonly id: "templates";
  readonly name: "templates";
  readonly controller: TemplatesRuntimeController;
  reset(): void;
  dispose(): void;
}

export interface TemplatesRuntimeDescriptor {
  readonly id: "templates";
  readonly name: "templates";
  activate(deps?: TemplatesRuntimeDeps): TemplatesRuntimeActivation;
}

export function activateTemplatesRuntime(
  deps?: TemplatesRuntimeDeps,
): TemplatesRuntimeActivation {
  const controller = createTemplatesRuntimeController(deps);
  return {
    id: "templates",
    name: "templates",
    controller,
    reset: () => controller.reset(),
    dispose: () => controller.dispose(),
  };
}

export const templatesRuntimeDescriptor: TemplatesRuntimeDescriptor = Object.freeze({
  id: "templates",
  name: "templates",
  activate: activateTemplatesRuntime,
});
