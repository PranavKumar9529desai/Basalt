/**
 * @workspace/utils — Pure algorithmic, path, lifecycle, and concurrency utilities.
 * Backend-free, DOM-free, and React-component-free.
 */

export {
  basename,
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
  formatDateDisplay,
  type FormatTimestampOptions,
} from "./format";

export {
  DisposableStore,
  toDisposable,
  useDisposables,
  type IDisposable,
  type DisposableLike,
  type DisposableItem,
} from "./disposable";

export { Emitter, type Event } from "./event";

export { RunOnceScheduler, type TimeoutHandle } from "./scheduler";

export { SingleFlight } from "./singleFlight";

export { Throttler } from "./throttler";

export {
  CancellationTokenSource,
  type CancellationToken,
} from "./cancellation";
