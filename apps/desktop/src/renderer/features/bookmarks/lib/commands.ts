import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import * as bookmarkService from "./bookmarkService";
import { useBookmarksStore } from "../store";

export function bookmarkGroupCommandDeclarations(): CommandDeclaration[] {
  return [
    commandDeclaration("bookmarks:reload", {
      available: () => true,
      action: () => {
        void bookmarkService.loadBookmarks();
      },
    }),
    commandDeclaration("bookmarks:create-group", {
      available: () => true,
      action: () => {
        void bookmarkService.createGroup();
      },
    }),
    commandDeclaration("bookmarks:collapse-all", {
      available: () => true,
      action: () => {
        const collapse = useBookmarksStore.getState().collapseAllGroups;
        const ids = bookmarkService.getAllGroupIds(
          bookmarkService.getBookmarksSnapshot(),
        );
        if (ids.length > 0) {
          collapse(ids);
          return;
        }
        void bookmarkService.loadBookmarks().then((items) => {
          collapse(bookmarkService.getAllGroupIds(items));
        });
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
