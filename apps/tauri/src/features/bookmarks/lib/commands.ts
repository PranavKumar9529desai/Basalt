import { commandService } from "@workspace/commands";
import { useBookmarksStore } from "../store";

commandService.registerCommand("bookmarks:reload", () => {
  void useBookmarksStore.getState().loadBookmarks();
});
