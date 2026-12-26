import {
  commandDeclaration,
  type CommandDeclaration,
} from "@workspace/commands";
import type { BookmarkItem } from "../types";

/** Service surface the bookmark group commands drive. */
export interface BookmarkCommandServicePort {
  load(): Promise<BookmarkItem[]>;
  createGroup(): Promise<string>;
  getSnapshot(): BookmarkItem[];
  getAllGroupIds(items?: BookmarkItem[]): string[];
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
        void service.load();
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
        const ids = service.getAllGroupIds(service.getSnapshot());
        if (ids.length > 0) {
          presentation.collapseAllGroups(ids);
          return;
        }
        void service.load().then((items) => {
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
