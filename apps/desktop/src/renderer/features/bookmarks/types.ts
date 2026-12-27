interface BookmarkBaseItem {
  id: string;
  ctime: number;
  title?: string;
}

interface BookmarkFileItem extends BookmarkBaseItem {
  type: "file";
  path: string;
}

interface BookmarkFolderItem extends BookmarkBaseItem {
  type: "folder";
  path: string;
}

interface BookmarkSearchItem extends BookmarkBaseItem {
  type: "search";
  query: string;
}

interface BookmarkHeadingItem extends BookmarkBaseItem {
  type: "heading";
  path: string;
  subpath: string;
}

export interface BookmarkGroupItem extends BookmarkBaseItem {
  type: "group";
  title: string;
  items: BookmarkItem[];
}

export type BookmarkItem =
  | BookmarkFileItem
  | BookmarkFolderItem
  | BookmarkSearchItem
  | BookmarkHeadingItem
  | BookmarkGroupItem;

/**
 * Structural slice of the app hub the bookmarks dock subscribes to.
 * Declared here since features sit below `shared/` in the layer order.
 */
export interface BookmarksAppLike {
  events: {
    on(topic: "vault:reset", listener: (payload: unknown) => void): () => void;
    on(
      topic: "bookmarks:changed",
      listener: (payload: unknown) => void,
    ): () => void;
    on(
      topic: "vault:structure-changed" | "vault:indexing-complete",
      listener: (payload: unknown) => void,
    ): () => void;
  };
}

/** Payload accepted by `addBookmark`, shared with command step providers. */
export type BookmarkInput =
  | { type: "file"; path: string; title?: string }
  | { type: "folder"; path: string; title?: string }
  | { type: "search"; query: string; title?: string }
  | { type: "heading"; path: string; subpath: string; title?: string };

