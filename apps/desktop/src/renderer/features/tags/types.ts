/** One row of `get_tag_counts` (mirrors the Rust `TagCount`). */
export interface TagEntry {
  /** Canonical tag key (no leading `#`). */
  tag: string;
  /** Notes carrying exactly this tag. */
  count: number;
  /** Notes carrying this tag or any child; what the pane renders. */
  recursive: number;
}
