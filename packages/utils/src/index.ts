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
  basename,
  basenameWithoutMd,
  dirname,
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
} from "./paths";

export {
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

export { isMacUserAgent } from "./platform";

export {
  leafModeForEvent,
  leafModeOrDefault,
  type LeafMode,
} from "./leafMode";

export { isEditableTarget } from "./dom";

export {
  useEventListener,
  type EventListenerOptions,
} from "./eventListener";

export {
  useListKeyboardNav,
  type ListKeyboardNav,
  type ListNavigationKeyEvent,
} from "./useListKeyboardNav";

export { RunOnceScheduler, type TimeoutHandle } from "./scheduler";

export { SingleFlight } from "./singleFlight";

export { Throttler } from "./throttler";

export {
  CancellationTokenSource,
  type CancellationToken,
} from "./cancellation";

export { RevisionStore } from "./revision";

export {
  ConvergingQueries,
  type ConvergingFetchArgs,
  type ConvergingQueriesOptions,
  type ConvergingResult,
} from "./converging";
