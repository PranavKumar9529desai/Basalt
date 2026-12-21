export {
  getPendingPasteAs,
  subscribePasteAsPicker,
  visiblePasteWarnings,
} from "./lib/pasteAsPicker";
export { getComposerStep, subscribeComposerStep } from "./lib/composerOverlay";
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
  parseFrontmatter,
  editFrontmatter,
  initFrontmatterWasm,
} from "./lib/frontmatter";
export { prefetchNote, invalidateNoteCache } from "./lib/noteIO";
