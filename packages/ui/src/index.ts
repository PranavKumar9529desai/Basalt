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

// Re-export all pure utilities from @workspace/utils for backwards compatibility
export * from "@workspace/utils";
