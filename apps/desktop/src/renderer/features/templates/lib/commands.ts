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
import { listTemplateNames } from "./templateNames";
import { useTemplatePickerStore, useTemplateRecentsStore } from "../store";

export async function insertTemplate(name: string): Promise<void> {
  const { insertTemplate: run } = await import("./insertTemplateAction");
  return run(name);
}

function commandPorts() {
  return {
    listTemplateNames,
    getRecentTemplates: () =>
      useTemplateRecentsStore.getState().recentTemplates,
    openPicker: () => useTemplatePickerStore.getState().open(),
    insertTemplate,
  };
}

export function createTemplatePaletteStep(): CommandPaletteStep {
  return createPaletteStep(commandPorts());
}

export function templateCommandDeclarations(): CommandDeclaration[] {
  return createTemplateCommandDeclarations(commandPorts());
}
