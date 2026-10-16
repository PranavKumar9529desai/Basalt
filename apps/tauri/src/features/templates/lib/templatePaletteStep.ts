import { commandService, type CommandPaletteOption, type CommandPaletteStep } from "@workspace/commands";
import { insertTemplate } from "./commands";
import { getRecentTemplates } from "./recentTemplates";
import { listTemplateNames } from "./templateNames";

export function createTemplatePaletteStep(): CommandPaletteStep {
  return {
    id: "templates:select",
    title: "Templates",
    placeholder: "Select a template to insert...",
    emptyText: "No templates found.",
    loadItems: async () => {
      const names = await listTemplateNames();
      const recents = getRecentTemplates();
      const recentSet = new Set(recents.filter((n) => names.includes(n)));
      const sorted = [
        ...recents.filter((n) => names.includes(n)),
        ...names.filter((n) => !recentSet.has(n)).sort((a, b) => a.localeCompare(b)),
      ];

      return sorted.map((name): CommandPaletteOption => ({
        id: name,
        name: name.replace(/\.md$/i, ""),
        category: recentSet.has(name) ? "Recent" : undefined,
        isRecent: recentSet.has(name),
        onSelect: () => insertTemplate(name),
      }));
    },
  };
}

commandService.registerStepProvider("templates:insert", createTemplatePaletteStep);
