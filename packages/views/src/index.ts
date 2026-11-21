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
  ViewIconType,
  ViewLinkTarget,
  ViewPlacement,
  ViewPriority,
  ViewProps,
  OpenNoteOptions,
  PastePolicy,
  ViewServices,
  ViewSide,
  ViewTabInfo,
} from "./types/index";

export {
  type AssociationMap,
  type ContentKind,
  type DocumentKind,
  type EntryFacts,
  type Route,
} from "./types/index";

export {
  PreviewRegistry,
  previewRegistry,
  ViewRegistry,
  viewRegistry,
  WorkingCopyRegistry,
  workingCopyRegistry,
  type WorkingCopy,
  ViewStateRegistry,
  viewStateRegistry,
  type ViewStateProvider,
} from "./registry/index";

export {
  getViewServices,
  installViewServices,
  subscribeViewServices,
  useViewServices,
} from "./services/index";

export {
  useCachedPreview,
  useDebouncedDocument,
  useDocumentModel,
  useParsedPreview,
  type ParsedPreviewState,
  type CachedPreviewOptions,
  type CachedPreviewResult,
  type UseDebouncedDocumentOptions,
  type UseDocumentModelOptions,
} from "./hooks/index";

export {
  pickFocus,
  type FocusCandidate,
  type FocusTarget,
} from "./lib/preview-focus";

export {
  bumpVaultRevision,
  getVaultRevision,
  subscribeVaultRevision,
  useVaultRevision,
} from "./lib/vaultRevision";
