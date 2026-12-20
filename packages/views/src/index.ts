/**
 * @workspace/views — public API barrel.
 */

export {
  normalizePasteMediaFetch,
  type PasteMediaFetchMode,
} from "./types/services";

export type {
  FileChangeBatch,
  FileChangeItem,
  PastedImageData,
  PreviewAlign,
  PreviewFit,
  PreviewPadding,
  PreviewRenderProps,
  PreviewSize,
  PreviewVariant,
  RenameResult,
  ResolvedViewDescriptor,
  ViewComponent,
  ViewDescriptor,
  ViewLinkTarget,
  ViewPlacement,
  ViewPriority,
  ViewHistoryEntry,
  ViewHistorySnapshot,
  ViewLeafHistory,
  ViewProps,
  OpenNoteOptions,
  PastePolicy,
  PathMove,
  PickerServices,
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
  WorkingCopyRegistry,
  type WorkingCopy,
  ViewStateRegistry,
  type ViewStateProvider,
} from "./registry/index";

export {
  DocumentAuthority,
} from "./document/authority";

export {
  DocumentConflictError,
  DOCUMENT_CONFLICT_CODE,
  isDocumentConflictError,
  type AcquireOptions,
  type DocumentConflictState,
  type DocumentLease,
  type DocumentLeaseState,
  type DocumentRev,
  type LeafAdapter,
  type LeafPersistCas,
} from "./document/types";

export {
  getViewEndpoints,
  getViewServices,
  getViewTransport,
  installViewServices,
  subscribeViewServices,
  useViewServices,
  getPickerServices,
  installPickerServices,
  subscribePickerServices,
  usePickerServices,
} from "./services/index";

export {
  stableDocumentFingerprint,
  useCachedPreview,
  useDocumentLease,
  useDocumentModel,
  useParsedPreview,
  type DocumentCasExpectation,
  type DocumentLeaseHandle,
  type DocumentWithRev,
  type ParsedPreviewState,
  type CachedPreviewOptions,
  type CachedPreviewResult,
  type UseDocumentLeaseOptions,
  type UseDocumentModelOptions,
} from "./hooks/index";

export {
  pickFocus,
  type FocusCandidate,
  type FocusTarget,
} from "./lib/preview-focus";

export {
  DocumentPreview,
  type DocumentPreviewFocus,
  type DocumentPreviewMarkdownProps,
  type DocumentPreviewProps,
} from "./components/DocumentPreview";

export {
  PreviewFrame,
  type PreviewFrameProps,
} from "./components/PreviewFrame";

export { DocumentConflictBanner } from "./components/DocumentConflictBanner";

export {
  LeafHistoryControls,
  type LeafHistoryControlsProps,
} from "./components/LeafHistoryControls";

export {
  normalizePreviewSvg,
  type NormalizedPreviewSvg,
} from "./lib/preview-svg";

export {
  DEFAULT_PREVIEW_TRUNCATE_CHARS,
  DEFAULT_PREVIEW_TRUNCATE_LINES,
  PreviewLruCache,
  buildLoadedPreview,
  classifyPreviewEntry,
  clearDocumentPreviewCache,
  getCachedDocumentPreview,
  getDocumentPreviewRevision,
  loadDocumentPreview,
  previewCacheKey,
  subscribeDocumentPreviewInvalidation,
  truncateMarkdownPreview,
  type AssetBadgeDescriptor,
  type AssetBadgeKind,
  type LoadDocumentPreviewOptions,
  type LoadedDocumentPreview,
  type PreviewEntryClassification,
} from "./lib/preview-cache";

export {
  emitPreviewEvent,
  registerPreviewCacheReset,
  resetAllPreviewCaches,
  setPreviewObserver,
  type PreviewObserver,
  type PreviewTraceEvent,
  type PreviewTraceStage,
} from "./lib/preview-trace";
