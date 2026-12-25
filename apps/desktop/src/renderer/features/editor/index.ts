// Native UI entry for the editor feature (no React).
export {
  createMarkdownEditorBasaltView,
  createMarkdownEditorView,
  MARKDOWN_VIEW_TYPE,
  type MarkdownEditorViewOptions,
} from "./components/EditorLeafView";
export {
  mountCommandPalette,
  type MountCommandPaletteOptions,
  type CommandPaletteHandle,
} from "./components/CommandPalette.native";
export {
  mountPasteAsPicker,
  type PasteAsPickerOptions,
  type PasteAsPickerHandle,
} from "./components/PasteAsPicker.native";
export {
  mountComposerOverlay,
  type ComposerOverlayHandle,
} from "./components/ComposerOverlay.native";
export {
  getPendingPasteAs,
  dismissPasteAsPicker,
  subscribePasteAsPicker,
  visiblePasteWarnings,
} from "./lib/pasteAsPicker";
export {
  getComposerStep,
  dismissComposerStep,
  subscribeComposerStep,
} from "./lib/composerOverlay";
export {
  useCommandPaletteStore,
  useEditorStatusStore,
  useLightboxStore,
  useRenameSignalStore,
  useTableCursorStore,
} from "./store";
export {
  EditorControllerRegistry,
  getEditorControllerRegistry,
  installEditorControllerRegistry,
  setEditorControllerRegistryForTest,
} from "./lib/registry";
export type { EditorController } from "./lib/controller";
export type { EditorViewServices } from "./types";
export { linkSurfaceConfig } from "./lib/controller/linkSurface";
export { installSubpathResolver } from "./lib/wikilink-wasm";
export { HoverPopoverManager } from "./lib/popover/manager";
export {
  pluginRuntime,
  installPluginRuntime,
  type PluginRuntime,
  type ExtensionSpec,
} from "./lib/pluginRuntime";

export {
  bindEditorWasmRuntime,
  loadEditorWasmExports,
  type EditorWasmRuntimeLike,
} from "./lib/frontmatter-wasm";
export {
  parseFrontmatter,
  editFrontmatter,
  initFrontmatterWasm,
} from "./lib/frontmatter";
export { prefetchNote, invalidateNoteCache } from "./lib/noteIO";
