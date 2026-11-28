import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import { useBookmarksStore } from "../store";

export function bookmarkGroupCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("bookmarks:reload", {
      available: () => true,
      action: () => {
        void useBookmarksStore.getState().loadBookmarks();
      },
    }),
    commandDeclaration("bookmarks:create-group", {
      available: () => true,
      action: () => {
        void useBookmarksStore.getState().createGroup();
      },
    }),
    commandDeclaration("bookmarks:collapse-all", {
      available: () => true,
      action: () => {
        useBookmarksStore.getState().collapseAllGroups();
      },
    }),
    commandDeclaration("bookmarks:expand-all", {
      available: () => true,
      action: () => {
        useBookmarksStore.getState().expandAllGroups();
      },
    }),
  ];
}
