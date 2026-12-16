export type FolderViewLayout = "cards" | "list";
export type FolderViewSortField = "name" | "modified" | "created" | "kind" | "manual";
export type SortDirection = "asc" | "desc";
export type FolderViewEntryKind = "folder" | "note" | "asset";

export interface FolderViewSort {
  field: FolderViewSortField;
  direction: SortDirection;
}

export interface FolderViewState {
  version: number;
  layout: FolderViewLayout;
  sort: FolderViewSort;
  folders_first: boolean;
  manual_order: string[];
}

export interface FolderViewEntry {
  path: string;
  name: string;
  is_folder: boolean;
  kind: FolderViewEntryKind;
  extension: string | null;
  modified_ms: number | null;
  created_ms: number | null;
  size_bytes: number | null;
  child_count?: number;
  preview_children?: string[];
}

export interface FolderViewResult {
  folder_path: string;
  display_name: string;
  state: FolderViewState;
  items: FolderViewEntry[];
  total_count: number;
  offset: number;
  has_more: boolean;
}

/** Minimal row shape shared by move/drag helpers (path + folder flag). */
export interface FolderPathRow {
  path: string;
  is_folder: boolean;
}
