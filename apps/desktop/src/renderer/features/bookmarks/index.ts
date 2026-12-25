// Lazy UI entry for the bookmarks feature.
import { lazy } from "react";

export const DockBookmarks = lazy(() =>
  import("./components/DockBookmarks").then((m) => ({
    default: m.DockBookmarks,
  })),
);

// TEMPORARY (until T14): pre-existing compatibility exports for the dock,
// commands, and persistence facade. Runtime API lives only in `./runtime`.
export { bookmarkGroupCommandDeclarations } from "./lib/commands";
export {
  BookmarkService,
  addBookmark,
  attachBookmarkService,
  createBookmarkService,
  createGroup,
  detachBookmarkService,
  getAllGroupIds,
  getBookmarksSnapshot,
  isPathBookmarked,
  loadBookmarks,
  removeBookmark,
  renameBookmark,
  resetBookmarks,
  subscribeBookmarks,
  toggleBookmarkPath,
} from "./lib/bookmarkService";
export type { BookmarkServiceOptions } from "./lib/bookmarkService";
export { useBookmarksStore } from "./store";
export type {
  BookmarkInput,
  BookmarkItem,
  BookmarkGroupItem,
  BookmarksAppLike,
} from "./types";
