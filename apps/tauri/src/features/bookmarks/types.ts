export type BookmarkItemType =
  | "file"
  | "folder"
  | "search"
  | "heading"
  | "group";

export interface BookmarkBaseItem {
  id: string;
  ctime: number;
  title?: string;
}

export interface BookmarkFileItem extends BookmarkBaseItem {
  type: "file";
  path: string;
}

export interface BookmarkFolderItem extends BookmarkBaseItem {
  type: "folder";
  path: string;
}

export interface BookmarkSearchItem extends BookmarkBaseItem {
  type: "search";
  query: string;
}

export interface BookmarkHeadingItem extends BookmarkBaseItem {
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

export interface BookmarksData {
  items: BookmarkItem[];
}
