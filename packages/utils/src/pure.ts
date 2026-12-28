/**
 * @workspace/utils/pure — React-free pure algorithmic, path, lifecycle,
 * concurrency, and DOM-predicate utilities.
 *
 * Host-free: no `electron`, host IPC, business state, React, or React DOM.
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
  isSameOrDescendantPath,
  joinPath,
  label,
  movedPath,
  normalizePath,
  pathWithoutExt,
  pathWithoutMd,
  segmentsOf,
  stemOf,
  type PathMove,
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
  type IDisposable,
  type DisposableLike,
  type DisposableItem,
} from "./disposable";

export {
  clampProgress,
  formatVersion,
  safeHttpUrl,
} from "./updateFormat";

export {
  signal,
  computed,
  effect,
  untrack,
  batch,
  createSignalStore,
  SignalCycleError,
  type SignalStore,
  type Cleanup,
  type EffectFn,
  type EffectHandle,
  type EffectOptions,
  type Equals,
  type ReadonlySignal,
  type Signal,
  type SignalOptions,
} from "./signal";

export { Emitter, type Event } from "./event";

export { isObjectRecord } from "./guards";

export { hasErrorCode, isConflict, isSuperseded } from "./errorCode";

export { isMacUserAgent } from "./platform";

export { leafModeForEvent, leafModeOrDefault, type LeafMode } from "./leafMode";

export { isEditableTarget } from "./dom";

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
