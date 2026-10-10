/**
 * @workspace/views — public API barrel (ADR-011). External consumers should
 * only import from here:
 *   import { viewRegistry } from "@workspace/views"
 */

export { LeafRegistry, leafRegistry } from "./leaf-registry";
export { LeafServicesProvider, useLeafServices } from "./leaf-services";
export { useDebouncedDocument, useDocumentModel } from "./useDebouncedDocument";
export { useCachedPreview } from "./useCachedPreview";
export type {
  CachedPreviewOptions,
  CachedPreviewResult,
} from "./useCachedPreview";
export type { UseDebouncedDocumentOptions } from "./useDebouncedDocument";
export type { LeafLinkTarget, LeafServices } from "./leaf-services";
export type {
  LeafDescriptor,
  LeafProps,
  LeafTabInfo,
  PastedImageData,
  RenameResult,
} from "./leaf-types";
export { ViewRegistry, viewRegistry } from "./registry";
export { PreviewRegistry, previewRegistry } from "./preview-registry";
export type { PreviewDescriptor, PreviewRenderProps } from "./preview-registry";
export type {
  ViewDescriptor,
  ViewHeaderActionsType,
  ViewIconType,
  ViewSide,
} from "./types";
