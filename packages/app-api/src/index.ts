export {
  normalizePasteMediaFetch,
  type AssociationMap,
  type ContentKind,
  type CreateNoteFromQueryOptions,
  type DocumentKind,
  type EntryFacts,
  type FileChangeBatch,
  type FileChangeItem,
  type OpenNoteOptions,
  type PasteMediaFetchMode,
  type PastePolicy,
  type PastedImageData,
  type PathMove,
  type PreviewAlign,
  type PreviewFit,
  type PreviewPadding,
  type PreviewRenderProps,
  type PreviewSize,
  type PreviewVariant,
  type RenameResult,
  type Route,
  type ViewHistoryEntry,
  type ViewHistorySnapshot,
  type ViewLeafHistory,
  type ViewLeafVisibility,
  type ViewLinkTarget,
  type ViewProps,
  type ViewTabInfo,
} from "./domain";

export {
  EventBus,
  type AppEventHandler,
  type AppEventMap,
  type AppEventTopic,
  type BootStagePayload,
  type FocusTargetLike,
  type IndexingCompletePayload,
  type IndexingProgressPayload,
  type LinkTargetResult,
  type NoteOutline,
  type PluginsChangedPayload,
  type SettingsChangedPayload,
  type ThemeBundlePayload,
  type VaultChangeBatchView,
  type VaultEventDroppedPayload,
  type VaultEventDroppedReason,
  type VaultResetPayload,
  type VaultRevalidatedPayload,
  type VaultRevisionPayload,
  type WorkspaceActiveLeafPayload,
  type WorkspaceEventMap,
  type WorkspaceEventSink,
  type WorkspaceEventTopic,
  type WorkspaceLayoutChangeKind,
  type WorkspaceTabsChangedPayload,
} from "./events";

export {
  isNativeViewDescriptor,
  type BasaltView,
  type BasaltViewDescriptor,
  type ResolvedViewDescriptor,
  type ViewDescriptorMetadata,
  type ViewFactory,
  type ViewHeaderMode,
  type ViewLeafHistorySnapshot,
  type ViewLeafSurface,
  type ViewMountContext,
  type ViewPlacement,
  type ViewPriority,
  type ViewSide,
  type ViewStateUpdateMeta,
  type WorkspaceLeafHandle,
} from "./views";

export {
  DOCUMENT_CONFLICT_CODE,
  DocumentConflictError,
  isDocumentConflictError,
  type AcquireOptions,
  type DocumentConflictState,
  type DocumentLease,
  type DocumentLeaseState,
  type DocumentRev,
  type LeafAdapter,
  type LeafPersistCas,
  type LeafSaveResult,
} from "./document/types";

export { DocumentPath, type LeaseRecord } from "./document/documentPath";

export { DocumentAuthority } from "./document/authority";

export {
  matchesSavedDocumentFingerprint,
  matchesSavedTextFingerprint,
  savedTextFingerprint,
  savedTextFingerprintLength,
  stableDocumentFingerprint,
  type SavedTextDocument,
} from "./document/fingerprint";

export {
  ViewStateRegistry,
  type ViewStateProvider,
} from "./viewStateRegistry";

export {
  type AppApiResolvedViewDescriptor,
  type ViewServices,
} from "./services";

export {
  type AppHub,
  type BasaltHost,
  type HostUpdateController,
  type DocumentLeaseService,
  type EditorControllerLike,
  type EditorControllersLike,
  type FileChangeSubscription,
  type PluginHostService,
  type RecentsService,
  type SettingsService,
  type VaultIndexingProgress,
  type VaultIndexingSnapshot,
  type VaultResetRegistry,
  type VaultRuntime,
  type VaultService,
  type VaultSessionInfo,
  type VaultTreeSortOrder,
  type ViewRegistryService,
} from "./host";
export type {
  GraphLeafHandleLike,
  GraphSessionCallResultLike,
  GraphSessionServiceLike,
  GraphSessionStaleResultLike,
} from "./services";
