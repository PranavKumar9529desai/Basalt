// Native UI entry for the assets feature (no React).
export { fetchAssets } from "./lib/assetIPC";
export { filterAssets } from "./lib/filterAssets";
export { toPickerCandidate as assetToPickerCandidate } from "./lib/toPickerCandidate";
export type { AssetFilter, AssetInfo } from "./types";
