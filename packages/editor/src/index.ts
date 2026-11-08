/**
 * @workspace/editor — public API barrel. External consumers should only
 * import from here:
 *   import { createEditorExtensions } from "@workspace/editor"
 *
 * Surface rule — every name in this file is imported from the barrel by an
 * external consumer (apps/desktop or packages/views); zero-consumer internals
 * live in their home modules and are reachable only via relative imports or
 * a documented subpath (see package.json exports). `public-api.test.ts`
 * pins this list — a new external import must update both. Each name has
 * exactly one canonical path: the barrel OR its subpath, never both.
 */

export type {
  ContextMenuLinkTarget,
  ContextMenuMediaTarget,
  ContextMenuState,
} from "./input/context-menu";
export {
  contextMenuExtension,
  extractContextMenuState,
  isPointInsideSelection,
  reconcileSelection,
} from "./input/context-menu";

export type { EditorConfig } from "./types";
export type { LinkTargetKind } from "./facets";

export type { EditorExtensionGroups } from "./editor-groups";
export { createEditorExtensionGroups } from "./editor-groups";
export {
  createEditorExtensions,
  readingExtensions,
  readingModeExtras,
} from "./editor";
export { openFind } from "./search/find-commands";
export type { LinkHoverTarget } from "./types";
export { linkHoverPlugin } from "./syntax/link-hover-plugin";

export { clearEditorCaches } from "./block-widgets/cache";
export { clearQueryCache } from "./block-widgets/dql-widget";
export type { QueryResult } from "./block-widgets/query-types";

export {
  clearTaskQueryCache,
  refreshTaskQueryWidgets,
} from "./block-widgets/task-query-widget";
export { refreshBlockWidgets } from "./block-widgets/query-refresh";
export {
  clearMermaidCache,
  refreshMermaidWidgets,
} from "./block-widgets/mermaid-widget";
export { clearMathCache } from "./block-widgets/math-widget";
export type {
  TaskQuery,
  TaskRowActionFn,
} from "./block-widgets/task-query-widget";

export { requestPreviewRebuild } from "./preview/live-preview";
export {
  DEFAULT_EDITOR_SETTINGS,
  editorSettingsCompartment,
  editorSettingsExtensions,
} from "./editor-settings";
export type { EditorSettings } from "./editor-settings";
export { findSubpathOffset } from "./preview/subpath";
export { collectNoteOutline } from "./preview/outline";
export type { NoteOutline } from "./preview/outline";
export { captureFoldInfo, foldEffectsFor } from "./preview/fold-state";
export type { FoldInfo } from "./preview/fold-state";


export { findActiveMarkdownEditor, activeNoteTitle } from "./lib/active-editor";

export { attachScrollHeader } from "./scroll-header";

export { sanitizeHtml } from "./preview/html-sanitize";


export { handleTagsInLine } from "./preview/inline-marks";

export { renderModeFacet, renderModeReading } from "./preview/render-mode";

export { targetFromWikiLinkNode } from "./syntax/wiki-links";

export {
  buildPluginExtensions,
  parsePluginExtension,
  type ExtensionSpec,
  type PluginExtensionBundle,
  type PluginBlockWidgetSpec,
} from "./plugin-runtime";

export { pluginBlockWidgetSpec } from "./block-widgets/plugin-block-widget";
export type { PluginBlockWidgetConfig } from "./block-widgets/plugin-block-widget";
