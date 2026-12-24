import type { CommandDeclaration } from "@workspace/commands";
import * as bookmarkService from "./bookmarkService";
import { createBookmarkGroupCommandDeclarations } from "./commandDeclarations";
import { useBookmarksStore } from "../store";

export function bookmarkGroupCommandDeclarations(): CommandDeclaration[] {
  return createBookmarkGroupCommandDeclarations(bookmarkService, {
    collapseAllGroups: (groupIds) =>
      useBookmarksStore.getState().collapseAllGroups(groupIds),
    expandAllGroups: () => useBookmarksStore.getState().expandAllGroups(),
  });
}
