import type { Extension } from "@codemirror/state";
import { blockWidgetSpecsFacet } from "./block-widgets/registry";
import {
  noteEmbedBlockSpec,
  NOTE_EMBED_THEME,
} from "./block-widgets/note-embed-widget";
import type { EditorConfig } from "./types";
import { createEditorExtensionGroups } from "./editor-groups";
import {
  readingExtensions as readingSurfaceExtensions,
  readingModeExtras as readingSurfaceModeExtras,
  type ReadingSurfaceConfig,
} from "./reading-surface";

/**
 * The full production extension stack. Order here is behavior — groups are
 * composed in the same order the monolithic list used to be.
 */
export function createEditorExtensions(config: EditorConfig): Extension[] {
  const g = createEditorExtensionGroups(config);
  return [
    ...g.base,
    ...g.syntax,
    ...g.input,
    ...g.livePreview,
    ...g.suggestions,
    ...g.links,
    ...g.blockWidgets,
  ];
}

function noteEmbedWidgetExtensions(): Extension[] {
  return [
    blockWidgetSpecsFacet.of(noteEmbedBlockSpec),
    NOTE_EMBED_THEME,
  ];
}

/**
 * Full extension stack for reading mode (ADR-022). Uses the same grammar and
 * live-preview decoration engine as edit mode, but configured read-only:
 *
 * - All block widgets render rich content (no cursor to reveal raw source).
 * - DQL query blocks execute and render live results.
 * - `![[embed]]` resolves to actual media via `resolveAssetFacet`.
 * - Wikilinks and links are clickable via `readingLinkHandler`.
 * - `EditorState.readOnly` + `EditorView.editable` disable editing.
 *
 * The caller provides dependency facets (runQuery, resolveAsset, etc.) via the
 * config object. The returned extensions are used with a CM6 Compartment in
 * `EditorController.setMode()` to switch between edit and reading modes
 * without recreating the view.
 */
export function readingExtensions(config: ReadingSurfaceConfig): Extension[] {
  return readingSurfaceExtensions(config, noteEmbedWidgetExtensions());
}

/** Reading-specific extensions only — block widgets (reading config), embed media,
 * link handler, readOnly/editable. Used inside the mode compartment; the shared
 * grammar + live-preview live outside the compartment. */
export function readingModeExtras(config: ReadingSurfaceConfig): Extension[] {
  return readingSurfaceModeExtras(config, noteEmbedWidgetExtensions());
}
