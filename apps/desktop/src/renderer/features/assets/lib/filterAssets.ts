import type { AssetFilter, AssetInfo } from "../types";

/** Pure filter pipeline for the assets list — testable, shared by the view. */
export function filterAssets(
  assets: AssetInfo[],
  filter: AssetFilter,
  search: string,
  showDuplicatesOnly: boolean,
  showOrphansOnly: boolean,
): AssetInfo[] {
  let list = assets;

  // Filter by type
  if (filter !== "all") {
    list = list.filter((a) => a.file_type === filter);
  }

  // Orphans only
  if (showOrphansOnly) {
    list = list.filter(
      (a) => a.embeds_by.length === 0 && a.linked_by.length === 0,
    );
  }

  // Duplicates only — group by content_hash, keep groups with >1 member
  if (showDuplicatesOnly) {
    const counts = new Map<string, number>();
    for (const a of assets) {
      if (a.content_hash) {
        counts.set(a.content_hash, (counts.get(a.content_hash) ?? 0) + 1);
      }
    }
    list = list.filter(
      (a) => a.content_hash && (counts.get(a.content_hash) ?? 0) > 1,
    );
  }

  // Search by filename
  if (search.trim()) {
    const q = search.toLowerCase();
    list = list.filter((a) => a.file_name.toLowerCase().includes(q));
  }

  return list;
}
