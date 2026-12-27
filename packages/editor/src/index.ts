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
  searchQueryAt,
} from "./input/context-menu";

export type {
  EditorConfig,
  MaterializeRemoteImageFn,
  RemoteImageSaveOutcome,
} from "./types";
export type { LinkTargetKind } from "./facets";

export type { EditorExtensionGroups } from "./editor-groups";
export { createEditorExtensionGroups } from "./editor-groups";
export {
  createEditorExtensions,
  readingExtensions,
  readingModeExtras,
} from "./editor";
export { createStandaloneLivePreviewExtensions } from "./preview/standalone-live-preview";
export { openFind } from "./search/find-commands";
export type { EditorCapabilities } from "./capabilities";
export type {
  ComposerOption,
  ComposerResolve,
  ComposerStep,
  ComposerStepRequest,
} from "./composer/types";
export { TASK_INSERT_FLOW_ID } from "./composer/flows";
export { HIGHLIGHT_COLORS } from "./pure/highlight-colors";
export type { HighlightColor, HighlightColorId } from "./pure/highlight-colors";
export type { BlockType } from "./input/formatting-block";
export {
  hasTaskInSelection,
  toggleTaskCheckbox,
} from "./input/outliner-keymap";
export { openComposerSession } from "./composer/session";
export type { LinkHoverTarget } from "./types";
export { linkHoverPlugin } from "./syntax/link-hover-plugin";

export type { QueryResult } from "./block-widgets/query-types";

export {
  invalidateBlockWidgets,
  invalidateBlockWidgetsForPaths,
} from "./block-widgets/registry";
export { MERMAID_APPEARANCE_EVENT } from "./block-widgets/mermaid-widget";
export { clearMermaidCache } from "./pure/mermaid-cache";
export { clearMathCache } from "./math/engine";
export { clearDrawingSvgCache } from "./block-widgets/drawing-widget";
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
export { collectNoteOutline, headingText } from "./preview/outline";
export type { NoteOutline } from "./preview/outline";
export type {
  DocumentItem,
  DocumentItemScan,
  DocumentItemScanner,
  RailActiveContext,
  RailAnchor,
  RailConfig,
  RailItem,
  RailProvider,
  RailProviderContext,
  RailSnapshot,
} from "./rail/types";
export {
  EMPTY_RAIL_SNAPSHOT,
  RAIL_DEBOUNCE_MS,
  RailController,
  buildRailSnapshot,
  headingsRailProvider,
  railControllerFor,
  railExtension,
  resolveActiveRailItem,
} from "./rail";
export { captureFoldInfo, foldEffectsFor } from "./preview/fold-state";
export {
  bodyStart,
  hasTextFrontmatterOpener,
} from "./frontmatter/body-start";
export type { FoldInfo } from "./preview/fold-state";
export {
  foldAllTargets,
  foldLess,
  foldMore,
  foldSettingsFacet,
  toggleFoldTargets,
} from "./preview/folds";
export {
  foldSettingsCompartment,
  foldSettingsConfig,
  foldSettingsExtensions,
  unfoldDisabledFolds,
} from "./preview/folds";
export type { FoldSettings } from "./preview/folds";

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

export {
  blockLanguageDescriptors,
  builtinBlockLanguages,
  isBlockLanguageTag,
  registerBlockLanguage,
  unregisterBlockLanguage,
} from "./syntax/block-languages";
export type {
  BlockLanguageDescriptor,
  BlockLanguageRegistration,
  BuiltinBlockLanguage,
  PluginBlockLanguageConfig,
} from "./syntax/block-languages";
