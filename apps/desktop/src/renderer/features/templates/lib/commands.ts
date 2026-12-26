/**
 * Legacy template command facade (lazy UI entry). The pure command metadata
 * lives in `templateCommands.ts`; the heavy editor action is loaded only on
 * demand from `insertTemplateAction.ts`.
 */
import type {
  CommandDeclaration,
  CommandPaletteStep,
} from "@workspace/commands";
import { createTemplateCommandDeclarations, createTemplatePaletteStep as createPaletteStep } from "./templateCommands";
import type { TemplatesPresentation } from "../store";

export async function insertTemplate(
  name: string,
  presentation: TemplatesPresentation,
): Promise<void> {
  const { insertTemplate: run } = await import("./insertTemplateAction");
  return run(name, presentation);
}

function commandPorts(presentation: TemplatesPresentation) {
  return {
    listTemplateNames: () => presentation.listTemplateNames(),
    getRecentTemplates: () =>
      presentation.recents.getState().recentTemplates,
    openPicker: () => presentation.picker.getState().open(),
    insertTemplate: (name: string) => insertTemplate(name, presentation),
  };
}

export function createTemplatePaletteStep(
  presentation: TemplatesPresentation,
): CommandPaletteStep {
  return createPaletteStep(commandPorts(presentation));
}

export interface TemplateCommandDeclarationOptions {
  getPresentation: () => TemplatesPresentation;
}

export function templateCommandDeclarations(
  options: TemplateCommandDeclarationOptions,
): CommandDeclaration[] {
  return createTemplateCommandDeclarations({
    listTemplateNames: () => options.getPresentation().listTemplateNames(),
    getRecentTemplates: () =>
      options.getPresentation().recents.getState().recentTemplates,
    openPicker: () => options.getPresentation().picker.getState().open(),
    insertTemplate: (name) => insertTemplate(name, options.getPresentation()),
  });
}
