import { expectSuccess, queries } from "@workspace/platform";
import { keybindingService } from "@workspace/keybindings";
import { registerBenchmarkEntries } from "../shared";
import { openNote } from "../shared/actions/workspaceActions";
// oxlint-disable-next-line basalt/no-deep-feature-imports -- boot severance (spec 4.1): import the leaf commands module only; the feature barrel pulls the heavy leaf view into the entry graph
import { setBaseOpener } from "../features/bases/lib/commands";
import { contributeCommands } from "../shared/commands/firstPartyDeclarations";

export function runBootContributions(): void {
  keybindingService.installPersistence({
    async load() {
      const raw = await queries.load_hotkeys().then(expectSuccess);
      if (!Array.isArray(raw)) return [];
      return raw.filter(
        (entry): entry is { command: string; hotkeys: string[] } =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as { command?: unknown }).command === "string" &&
          Array.isArray((entry as { hotkeys?: unknown }).hotkeys),
      );
    },
    async save(entries) {
      await queries.save_hotkeys({ data: entries }).then(expectSuccess);
    },
  });
  contributeCommands();
  setBaseOpener((path) => openNote(path));
  registerBenchmarkEntries();
}
