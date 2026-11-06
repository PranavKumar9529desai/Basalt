import { commandService } from "@workspace/commands";
import { useBookmarksStore } from "../store";

let registered = false;

/**
 * Registers this module's palette commands. Idempotent; called once from
 * `app-shell/contributions.ts` so importing a barrel never has side effects.
 */
export function registerBookmarksCommands(): void {
  if (registered) return;
  registered = true;

  commandService.registerCommand("bookmarks:reload", () => {
    void useBookmarksStore.getState().loadBookmarks();
  });
}
