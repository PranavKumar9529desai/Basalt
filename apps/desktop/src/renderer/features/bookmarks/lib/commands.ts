import type { CommandDeclaration } from "@workspace/commands";
import { createBookmarkGroupCommandDeclarations } from "./commandDeclarations";
import type { BookmarksPresentation } from "../runtime";

export function bookmarkGroupCommandDeclarations(
  getBookmarks: () => BookmarksPresentation,
): CommandDeclaration[] {
  return createBookmarkGroupCommandDeclarations(
    {
      load: () => getBookmarks().service.load(),
      createGroup: () => getBookmarks().service.createGroup(),
      getSnapshot: () => getBookmarks().service.getSnapshot(),
      getAllGroupIds: (items) => getBookmarks().service.getAllGroupIds(items),
    },
    {
      collapseAllGroups: (groupIds) =>
        getBookmarks().collapsed.getState().collapseAllGroups(groupIds),
      expandAllGroups: () =>
        getBookmarks().collapsed.getState().expandAllGroups(),
    },
  );
}
