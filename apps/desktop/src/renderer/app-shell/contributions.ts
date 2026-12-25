import { expectSuccess, type EndpointTables } from "@workspace/platform";
import { getBootEndpoints } from "../shared/session/bootTransport";
import {
  keybindingService,
  type CommandContributionHost,
  type KeybindingService,
} from "@workspace/keybindings/pure";
import { registerBenchmarkEntries } from "../shared";
import { openNote } from "../shared/actions/workspaceActions";
import { setBaseOpener } from "../features/bases";
import { contributeCommands } from "../shared/commands/firstPartyDeclarations";

export interface HostContributionServices {
  readonly keymap?: KeybindingService;
  readonly contributions?: CommandContributionHost;
}

export function runBootContributions(
  endpoints: EndpointTables = getBootEndpoints(),
  services: HostContributionServices = {},
): void {
  const targetKeymap = services.keymap ?? keybindingService;
  targetKeymap.installPersistence({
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
  contributeCommands();
  setBaseOpener((path) => openNote(path));
  registerBenchmarkEntries();
}
