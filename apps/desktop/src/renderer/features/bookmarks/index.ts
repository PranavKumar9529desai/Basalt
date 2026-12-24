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
export { DockBookmarks } from "./components/DockBookmarks";
