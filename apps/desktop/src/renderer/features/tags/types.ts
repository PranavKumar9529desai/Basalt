/** One row of `get_tag_counts` (mirrors the Rust `TagCount`). */
export interface TagEntry {
  /** Canonical tag key (no leading `#`). */
  tag: string;
  /** Notes carrying exactly this tag. */
  count: number;
  /** Notes carrying this tag or any child; what the pane renders. */
  recursive: number;
}

/** Persisted per-tag data (`tag_records` in WorkspaceDb). */
export interface TagRecord {
  key: string;
  color?: string | null;
  display?: string | null;
  description?: string | null;
  pinned?: boolean;
}
