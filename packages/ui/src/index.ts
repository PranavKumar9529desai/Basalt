/**
 * @workspace/ui — components are imported individually via deep paths for
 * tree-shaking (e.g. "@workspace/ui/components/ui/button"); this barrel only
 * re-exports utilities.
 */

export { cn } from "./lib/utils";
export {
  basename,
  extensionOf,
  migrateLegacyVaultPath,
  LEAF_EXTENSIONS,
  type ExtensionLeafKind,
  isCalendarPath,
  isNotePath,
  isCanvasPath,
  isDrawingPath,
  isKanbanPath,
  isMarkdownPath,
  label,
  normalizePath,
  pathWithoutExt,
  segmentsOf,
  stemOf,
} from "./lib/paths";
export {
  classifyMediaExtension,
  ASSET_VIEW_EXTENSIONS,
  MEDIA_EXTENSION_GROUPS,
} from "./lib/media";
export { formatSize } from "./lib/format";
