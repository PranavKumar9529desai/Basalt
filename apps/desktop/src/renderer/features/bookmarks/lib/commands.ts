import { commandService } from "@workspace/commands";
import { useBookmarksStore } from "../store";

let registered = false;

/**
 * Registers this module's palette commands. Idempotent; called once from
 * `app-shell/contributions.ts` so importing a barrel never has side effects.
 */
export function registerBookmarkGroupCommands(): void {
  if (registered) return;
  registered = true;

  commandService.registerCommand("bookmarks:reload", () => {
    void useBookmarksStore.getState().loadBookmarks();
  });

  commandService.registerCommand("bookmarks:create-group", () => {
    void useBookmarksStore.getState().createGroup();
  });

  commandService.registerCommand("bookmarks:collapse-all", () => {
    useBookmarksStore.getState().collapseAllGroups();
  });

  commandService.registerCommand("bookmarks:expand-all", () => {
    useBookmarksStore.getState().expandAllGroups();
  });
}
