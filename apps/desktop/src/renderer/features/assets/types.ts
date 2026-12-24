import type { AssetInfo } from "@workspace/platform";

/** Mirror of the Rust FileType enum — classification by extension. */
type AssetType = AssetInfo["file_type"];

export type { AssetInfo };

/** Active type filter in the shared asset picker. */
export type AssetFilter = "all" | AssetType;
