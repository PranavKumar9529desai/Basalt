// Lazy UI entry for the assets feature.

// TEMPORARY (until T14): pre-existing compatibility exports. Runtime API lives
// only in `./runtime`.
export { fetchAssets } from "./lib/assetIPC";
export { filterAssets } from "./lib/filterAssets";
export { toPickerCandidate as assetToPickerCandidate } from "./lib/toPickerCandidate";
export type { AssetFilter, AssetInfo } from "./types";
