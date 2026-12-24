import type { AssetFilter, AssetInfo } from "../types";

/** Pure filter pipeline for the shared asset picker. */
export function filterAssets(
  assets: AssetInfo[],
  filter: AssetFilter,
  search: string,
): AssetInfo[] {
  let list = assets;

  if (filter !== "all") {
    list = list.filter((a) => a.file_type === filter);
  }

  if (search.trim()) {
    const q = search.toLowerCase();
    list = list.filter((a) => a.file_name.toLowerCase().includes(q));
  }

  return list;
}
