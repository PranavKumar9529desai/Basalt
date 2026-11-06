import { commandService } from "@workspace/commands";
import { useSearchStore } from "../store";

let registered = false;

/**
 * Registers this module's palette commands. Idempotent; called once from
 * `app-shell/contributions.ts` so importing a barrel never has side effects.
 */
export function registerSearchCommands(): void {
  if (registered) return;
  registered = true;

  commandService.registerCommand(
    "search:open",
    (query?: unknown) => {
      if (typeof query === "string" && query.trim()) {
        void useSearchStore.getState().openSearchWithQuery(query.trim());
      } else {
        useSearchStore.getState().openSearch();
      }
    },
  );
  commandService.registerCommand(
    "switcher:open",
    useSearchStore.getState().openSwitcher,
  );
}
