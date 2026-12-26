/**
 * @workspace/ui — components are imported individually via deep paths for
 * tree-shaking (e.g. "@workspace/ui/components/ui/vanilla-primitive",
 * "@workspace/ui/components/command-palette"); this barrel only re-exports
 * utilities.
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

// Single utility surface: `@workspace/ui` and `@workspace/utils/pure` resolve
// to the same pure symbols, so feature code imports whichever reads best.
export * from "@workspace/utils/pure";
