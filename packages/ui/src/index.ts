/**
 * @workspace/ui — components are imported individually via deep paths for
 * tree-shaking (e.g. "@workspace/ui/components/ui/button"); this barrel only
 * re-exports utilities.
 */

export { cn } from "./lib/utils";
export {
  assetMimeType,
  assetSurface,
  classifyMediaExtension,
  isInAppAsset,
  ASSET_VIEW_EXTENSIONS,
} from "./lib/media";
export type { AssetKind, AssetSurface } from "./lib/media";

// Single utility surface: `@workspace/ui` and `@workspace/utils` resolve to
// the same symbols, so feature code imports whichever reads best.
export * from "@workspace/utils";

export { SearchablePicker } from "./components/searchable-picker";
export type {
  SearchablePickerFooterAction,
  SearchablePickerMode,
  SearchablePickerOption,
  SearchablePickerProps,
  SearchablePickerSubView,
} from "./components/searchable-picker";
