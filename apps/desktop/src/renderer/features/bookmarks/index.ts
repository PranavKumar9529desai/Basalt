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
  createBookmarkService,
  getAllGroupIds,
  isPathBookmarkedIn,
} from "./lib/bookmarkService";
export type { BookmarkServiceOptions } from "./lib/bookmarkService";
export type {
  BookmarkInput,
  BookmarkItem,
  BookmarkGroupItem,
  BookmarksAppLike,
} from "./types";
