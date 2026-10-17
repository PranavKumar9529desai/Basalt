/**
 * @workspace/views — public API barrel.
 */

export type {
  FileChangeBatch,
  FileChangeItem,
  PastedImageData,
  PreviewDescriptor,
  PreviewRenderProps,
  RenameResult,
  ViewComponent,
  ViewDescriptor,
  ViewHeaderActionsType,
  ViewIconType,
  ViewLinkTarget,
  ViewPlacement,
  ViewProps,
  ViewServices,
  ViewSide,
  ViewTabInfo,
} from "./types/index";

export {
  PreviewRegistry,
  previewRegistry,
  ViewRegistry,
  viewRegistry,
} from "./registry/index";

export {
  ViewServicesContext,
  ViewServicesProvider,
  useViewServices,
} from "./services/index";

export {
  useCachedPreview,
  useDebouncedDocument,
  useDocumentModel,
  type CachedPreviewOptions,
  type CachedPreviewResult,
  type UseDebouncedDocumentOptions,
  type UseDocumentModelOptions,
} from "./hooks/index";
