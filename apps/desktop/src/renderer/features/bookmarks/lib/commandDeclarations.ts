import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import type { BookmarkItem } from "../types";

/** Service surface the bookmark group commands drive. */
export interface BookmarkCommandServicePort {
  loadBookmarks(): Promise<BookmarkItem[]>;
  createGroup(): Promise<string>;
  getBookmarksSnapshot(): BookmarkItem[];
  getAllGroupIds(items: BookmarkItem[]): string[];
}

/** UI presentation port: the legacy adapter binds the zustand dock store. */
export interface BookmarkCommandPresentationPort {
  collapseAllGroups(groupIds: string[]): void;
  expandAllGroups(): void;
}

/**
 * Pure bookmark command declarations. All I/O and collapse presentation go
 * through the injected ports so this module stays boot-safe.
 */
export function createBookmarkGroupCommandDeclarations(
  service: BookmarkCommandServicePort,
  presentation: BookmarkCommandPresentationPort,
): CommandDeclaration[] {
  return [
    commandDeclaration("bookmarks:reload", {
      available: () => true,
      action: () => {
        void service.loadBookmarks();
      },
    }),
    commandDeclaration("bookmarks:create-group", {
      available: () => true,
      action: () => {
        void service.createGroup();
      },
    }),
    commandDeclaration("bookmarks:collapse-all", {
      available: () => true,
      action: () => {
        const ids = service.getAllGroupIds(service.getBookmarksSnapshot());
        if (ids.length > 0) {
          presentation.collapseAllGroups(ids);
          return;
        }
        void service.loadBookmarks().then((items) => {
          presentation.collapseAllGroups(service.getAllGroupIds(items));
        });
      },
    }),
    commandDeclaration("bookmarks:expand-all", {
      available: () => true,
      action: () => {
        presentation.expandAllGroups();
      },
    }),
  ];
}
