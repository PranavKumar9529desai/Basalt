// Native UI entry for the bookmarks feature (no React).
export {
  createBookmarksBasaltView,
  mountDockBookmarks,
  type DockBookmarksProps,
  type DockBookmarksHandle,
} from "./components/DockBookmarks.native";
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
