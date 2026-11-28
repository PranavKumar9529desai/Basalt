import { registerBenchmarkEntries } from "../shared";
import { openNote } from "../shared/actions/workspaceActions";
import { setBaseOpener } from "../features/bases";
import { contributeCommands } from "../shared/commands/firstPartyDeclarations";

export function runBootContributions(): void {
  contributeCommands();
  setBaseOpener((path) => openNote(path));
  registerBenchmarkEntries();
}
