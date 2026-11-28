import { registerBenchmarkEntries } from "../shared";
import { openNote } from "../shared/actions/workspaceActions";
import { setBaseOpener } from "../features/bases";
import { contributeCommands } from "../shared/commands/firstPartyDeclarations";

let executed = false;

export function runBootContributions(): void {
  if (executed) return;
  executed = true;

  contributeCommands();
  setBaseOpener((path) => openNote(path));
  registerBenchmarkEntries();
}
