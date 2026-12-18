/**
 * @workspace/utils — Pure algorithmic, path, lifecycle, concurrency, and
 * React-lifecycle utilities.
 *
 * Host-free: never imports `electron`, host IPC, or business state. DOM-adjacent
 * React hooks live here (`useDisposables`, `useEventListener`) because they are
 * generic framework plumbing, not feature logic or visual components; visual
 * primitives belong to `@workspace/ui`.
 */

export {
  FOLDER_URI_PREFIX,
  basaltNoteUri,
  folderPathFromUri,
  folderUriFor,
  isFolderUri,
  notePathFromUri,
  basename,
  basenameWithoutMd,
  dirname,
  extensionOf,
  migrateLegacyVaultPath,
  isCalendarPath,
  isBasePath,
  isNotePath,
  isCanvasPath,
  isDrawingPath,
  isKanbanPath,
  isMarkdownPath,
  joinPath,
  label,
  normalizePath,
  pathWithoutExt,
  segmentsOf,
  stemOf,
} from "./paths";

export {
  ASSET_FORMATS,
  IN_APP_ASSET_EXTENSIONS,
  IN_GRAPH_SUFFIXES,
  LEAF_EXTENSIONS,
  LEAF_SUFFIXES,
  OFFICE_DOC_EXTENSIONS,
  UNKNOWN_MIME,
  VAULT_COMPOUND_FORMATS,
  type AssetFormatEntry,
  type AssetKind,
  type AssetSurface,
  type CompoundFormatEntry,
  type ExtensionLeafKind,
  type LeafExtensionKind,
  type VaultCapabilities,
} from "./asset-formats.generated";

export {
  formatAbsoluteTimestamp,
  formatSize,
  formatRelativeTimestamp,
  type FormatTimestampOptions,
} from "./format";

export {
  DisposableStore,
  useDisposables,
  type IDisposable,
  type DisposableLike,
  type DisposableItem,
} from "./disposable";

export { Emitter, type Event } from "./event";

export { isObjectRecord } from "./guards";

export { hasErrorCode, isConflict, isSuperseded } from "./errorCode";

export { isMacUserAgent } from "./platform";

export {
  leafModeForEvent,
  leafModeOrDefault,
  type LeafMode,
} from "./leafMode";

export { isEditableTarget } from "./dom";

export { useEventListener, type EventListenerOptions } from "./eventListener";

export {
  useListKeyboardNav,
  type ListKeyboardNav,
  type ListNavigationKeyEvent,
} from "./useListKeyboardNav";

export {
  createDebouncer,
  createSeqGuard,
  RunOnceScheduler,
  type Debouncer,
  type SeqGuard,
  type TimeoutHandle,
} from "./scheduler";

export { SingleFlight } from "./singleFlight";

export { Throttler } from "./throttler";

export {
  CancellationTokenSource,
  type CancellationToken,
} from "./cancellation";

export { SparsePagedWindow } from "./sparsePagedWindow";

export { fuzzyMatch, type FuzzyMatchResult } from "./fuzzy";

export { useDebouncedValue } from "./useDebouncedValue";
