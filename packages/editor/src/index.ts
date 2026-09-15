/**
 * @workspace/editor — public API barrel. External consumers should only
 * import from here:
 *   import { createEditorExtensions } from "@workspace/editor"
 *
 * Surface rule — every name in this file is imported by an external
 * consumer (apps/tauri or packages/views); zero-consumer internals live in
 * their home modules and are reachable only via relative imports or a
 * documented subpath (see package.json exports). `public-api.test.ts`
 * pins this list — a new external import must update both. Each name has
 * exactly one legal path: the barrel OR its subpath, never both.
 */

export type {
  BenchmarkReportRow,
} from "./perf/benchmark";

export {
  editorBenchmarkState,
  formatBenchmarkReport,
  runIsolationBenchmark,
  runTypingBenchmark,
} from "./perf/benchmark";

export type {
  EditorExtensionGroups,
} from "./editor";

export {
  createEditorExtensionGroups,
  createEditorExtensions,
  readingExtensions,
  readingModeExtras,
} from "./editor";

export type {
  ContextMenuState,
} from "./input/context-menu";

export {
  contextMenuExtension,
} from "./input/context-menu";

export {
  tablePositionAtCursor,
} from "./input/table-navigation";

export {
  insertRowAbove,
  insertRowBelow,
  deleteRow,
  insertColumnLeft,
  insertColumnRight,
  deleteColumn,
} from "./input/table-mutations";

export type {
  MutationResult,
} from "./input/table-mutations";

export type {
  EditorConfig,
  FrontmatterModel,
  FrontmatterValue,
  ParseFrontmatterFn,
} from "./types";

export {
  clearQueryCache,
} from "./block-widgets/dql-widget";

export {
  clearTaskQueryCache,
  refreshTaskQueryWidgets,
  refreshBlockWidgets,
} from "./block-widgets/task-query-widget";

export type {
  TaskQuery,
  TaskRowActionFn,
} from "./block-widgets/task-query-widget";

export type {
  QueryResult,
} from "./block-widgets/dql-widget";

export {
  getBlockWidgetModel,
  requestPreviewRebuild,
} from "./preview/live-preview";

export {
  parseTaskSignifiers,
  cycleStatus,
  statusFromCheckboxChar,
  statusToCheckboxChar,
} from "./input/task-signifiers";

export {
  buildTaskLine,
} from "./lib/task-line";

export {
  findActiveMarkdownEditor,
} from "./lib/active-editor";

export {
  attachScrollHeader,
} from "./scroll-header";

export {
  sanitizeHtml,
} from "./preview/html-sanitize";

export {
  handleTagsInLine,
} from "./preview/inline-marks";

export {
  renderModeReading,
} from "./preview/render-mode";

export type {
  AmbiguousPasteRequest,
  AmbiguousPasteResolver,
  PasteRichChoice,
} from "./input/paste-extension";

export {
  RGBA_PASTE_DIMS_TYPE,
} from "./input/paste-extension";

export {
  startWatchdog,
  stopWatchdog,
  getWatchdogStats,
  formatWatchdogReport,
} from "./perf/watchdog";
