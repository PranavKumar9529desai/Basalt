import { basenameWithoutMd } from "@workspace/ui";
import {
  commandDeclaration,
  type CommandDeclaration,
  type CommandPaletteOption,
  type CommandPaletteStep,
} from "@workspace/commands";
import { rankTemplatesByRecents } from "./templateRuntime";

/** Injected actions/reads so command metadata stays boot-safe and pure. */
export interface TemplateCommandPorts {
  listTemplateNames(): Promise<string[]>;
  getRecentTemplates(): readonly string[];
  openPicker(): void;
  insertTemplate(name: string): void | Promise<void>;
}

export function createTemplatePaletteStep(
  ports: TemplateCommandPorts,
): CommandPaletteStep {
  return {
    id: "templates:select",
    title: "Templates",
    placeholder: "Select a template to insert...",
    emptyText: "No templates found.",
    loadItems: async () => {
      const names = await ports.listTemplateNames();
      const recents = ports.getRecentTemplates();
      const recentSet = new Set(recents.filter((n) => names.includes(n)));
      const sorted = rankTemplatesByRecents(names, recents);

      return sorted.map((name): CommandPaletteOption => ({
        id: name,
        name: basenameWithoutMd(name),
        category: recentSet.has(name) ? "Recent" : undefined,
        isRecent: recentSet.has(name),
        onSelect: () => {
          void ports.insertTemplate(name);
        },
      }));
    },
  };
}

/** Pure template command metadata; heavy UI/editor actions are injected. */
export function createTemplateCommandDeclarations(
  ports: TemplateCommandPorts,
): CommandDeclaration[] {
  return [
    commandDeclaration("templates:insert", {
      available: () => true,
      action: () => {
        ports.openPicker();
      },
      paletteStep: () => createTemplatePaletteStep(ports),
    }),
  ];
}
