export { CommandPalette } from "./components/CommandPalette";
export { initWorkspacePins } from "./lib/workspacePins";
export { EditorView } from "./components/EditorView";
export { PasteAsPicker } from "./components/PasteAsPicker";
export { getPendingPasteAs, subscribePasteAsPicker } from "./lib/pasteAsPicker";
export {
  useActiveNoteStore,
  useRenameSignalStore,
  useTableCursorStore,
} from "./store";
export { editorControllerRegistry } from "./lib/registry";
export type { EditorController } from "./lib/controller";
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
