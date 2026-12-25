import { getLiveEndpoints } from "../shared/session/liveEndpoints";
import type { CommandService } from "@workspace/commands/pure";
import { expectSuccess, type EndpointTables } from "@workspace/platform";
import type { KeybindingService } from "@workspace/keybindings/pure";
import { registerBenchmarkEntries } from "../shared";
import { openNote } from "../shared/actions/workspaceActions";
import type { ContributionHost } from "../shared/services/ContributionHost";
import { setBaseOpener } from "../features/bases";
import { contributeCommands } from "../shared/commands/firstPartyDeclarations";

export interface HostContributionServices {
  readonly commands: CommandService;
  readonly keymap: KeybindingService;
  readonly contributions: ContributionHost;
}

export function runBootContributions(
  endpoints: EndpointTables = getLiveEndpoints(),
  services?: HostContributionServices,
): void {
  if (!services) {
    throw new Error("runBootContributions requires host-owned services.");
  }
  services.keymap.installPersistence({
    async load() {
      const raw = await endpoints.queries.load_hotkeys().then(expectSuccess);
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
      await endpoints.queries.save_hotkeys({ data: entries }).then(expectSuccess);
    },
  });
  contributeCommands(services.contributions);
  setBaseOpener((path) => openNote(path));
  registerBenchmarkEntries();
}
