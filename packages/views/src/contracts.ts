/**
 * @workspace/views/contracts — React-free view contracts, registries, document
 * authority, service stores, and pure preview helpers.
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

export type {
  AssociationMap,
  ContentKind,
  DocumentKind,
  EntryFacts,
  Route,
} from "./types/index";

export {
  WorkingCopyRegistry,
  type WorkingCopy,
  ViewStateRegistry,
  type ViewStateProvider,
} from "./registry/index";

export { DocumentAuthority } from "./document/authority";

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

export { stableDocumentFingerprint } from "./document/fingerprint";

export {
  getViewEndpoints,
  getViewServices,
  getViewTransport,
  installViewServices,
  subscribeViewServices,
} from "./services/viewServicesStore";
export {
  getPickerServices,
  installPickerServices,
  subscribePickerServices,
} from "./services/pickerServicesStore";

export {
  pickFocus,
  type FocusCandidate,
  type FocusTarget,
} from "./lib/preview-focus";

export {
  normalizePreviewSvg,
  type NormalizedPreviewSvg,
} from "./lib/preview-svg";

export {
  emitPreviewEvent,
  registerPreviewCacheReset,
  resetAllPreviewCaches,
  setPreviewObserver,
  type PreviewObserver,
  type PreviewTraceEvent,
  type PreviewTraceStage,
} from "./lib/preview-trace";
