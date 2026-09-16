import type { Extension } from "@codemirror/state";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { embedMediaPlugin, EMBED_MEDIA_THEME } from "./input/embed-media";
import { TASK_CHECKBOX_THEME, taskListPlugin } from "./input/task-list";
import { LIVE_PREVIEW_THEME, livePreviewPlugin } from "./preview/live-preview";
import { codeSyntaxHighlightingExtension } from "./syntax/code-highlight-style";
import {
  frontmatterBlockWidgetGroup,
  frontmatterDimMode,
} from "./block-widgets/frontmatter-block";
import { readingLinkHandler } from "./preview/links";
import { renderModeReading } from "./preview/render-mode";
import type { EditorConfig } from "./types";
import {
  openExternalLinkFacet,
  openTagFacet,
  resolveAssetFacet,
} from "./facets";
import {
  commonBlockWidgetExtensions,
  createEditorExtensionGroups,
} from "./editor-groups";
import { createBasaltGrammar } from "./syntax/registry";

export {
  basaltMarkdownExtensions,
  commonBlockWidgetExtensions,
  createEditorExtensionGroups,
  type EditorExtensionGroups,
} from "./editor-groups";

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
/**
 * Markdown extensions for a read-only preview pane (search results, etc.).
 * Mirrors the `base` group's grammar without the interactive editor extras.
 * Registers the frontmatter block widget in read-only "dim" mode, so previews
 * keep the tinted-YAML presentation without a parser or an interactive panel.
 */
export function previewExtensions(): Extension[] {
  return [
    markdown({
      base: markdownLanguage,
      codeLanguages: languages,
      extensions: createBasaltGrammar(),
    }),
    codeSyntaxHighlightingExtension(),
    ...LIVE_PREVIEW_THEME,
    ...livePreviewPlugin,
    // Dim-mode frontmatter only: no parser, no interactive panel.
    ...frontmatterBlockWidgetGroup({}),
    frontmatterDimMode,
    // HTML + table widgets render in read-only previews too (no DQL).
    ...commonBlockWidgetExtensions(),
    // Read-only preview panes always fully render (no cursor-based reveal).
    renderModeReading,
    EditorView.lineWrapping,
  ];
}

/**
 * Full extension stack for reading mode (ADR-029). Uses the same grammar and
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
export function readingExtensions(config: {
  runQuery?: EditorConfig["runQuery"];
  runTasksQuery?: EditorConfig["runTasksQuery"];
  onOpenLink?: EditorConfig["onOpenLink"];
  onOpenTag?: EditorConfig["onOpenTag"];
  openExternalLink?: EditorConfig["openExternalLink"];
  resolveAsset?: EditorConfig["resolveAsset"];
  parseFrontmatter?: EditorConfig["parseFrontmatter"];
}): Extension[] {
  return [
    // Same markdown grammar + live-preview as edit mode.
    markdown({
      base: markdownLanguage,
      codeLanguages: languages,
      extensions: createBasaltGrammar(),
    }),
    codeSyntaxHighlightingExtension(),
    ...LIVE_PREVIEW_THEME,
    ...livePreviewPlugin,
    // Task widgets render in reading mode + PDF export snapshots too
    // (ADR-048 §17.1: the edit-mode-only gap). Checkbox clicks dispatch a
    // doc change; in a print snapshot there are no clicks, so export is
    // unaffected.
    TASK_CHECKBOX_THEME,
    taskListPlugin,
    // Block widgets — all render rich in read-only (no cursor to activate/deactivate).
    ...frontmatterBlockWidgetGroup({
      parseFrontmatter: config.parseFrontmatter,
    }),
    ...commonBlockWidgetExtensions({
      runQuery: config.runQuery,
      runTasksQuery: config.runTasksQuery,
      onOpenLink: config.onOpenLink,
    }),
    // Embed asset resolution facet.
    resolveAssetFacet.of(config.resolveAsset),
    // Tag pills — open search prefilled with tag:<tag>.
    openTagFacet.of(config.onOpenTag),
    // External http/https links — system browser via injected opener.
    openExternalLinkFacet.of(config.openExternalLink),
    // Reading-mode embed: resolves ![[file]] to actual media.
    EMBED_MEDIA_THEME,
    embedMediaPlugin,
    // Link click handling in reading mode.
    readingLinkHandler(),
    EditorView.lineWrapping,
  ];
}

/** Reading-specific extensions only — block widgets (reading config), embed media,
 * link handler, readOnly/editable. Used inside the mode compartment; the shared
 * grammar + live-preview live outside the compartment. */
export function readingModeExtras(config: {
  runQuery?: EditorConfig["runQuery"];
  runTasksQuery?: EditorConfig["runTasksQuery"];
  onOpenLink?: EditorConfig["onOpenLink"];
  onOpenTag?: EditorConfig["onOpenTag"];
  openExternalLink?: EditorConfig["openExternalLink"];
  resolveAsset?: EditorConfig["resolveAsset"];
  parseFrontmatter?: EditorConfig["parseFrontmatter"];
}): Extension[] {
  return [
    // Task chrome (checkbox widgets, priority badges, date/tag chips) must be
    // present in reading mode too — ADR-048 §17.1 flagged it as edit-only.
    // Checkbox clicks dispatch a doc change, which works on readOnly states
    // (Obsidian parity: toggling in reading mode edits the note).
    TASK_CHECKBOX_THEME,
    taskListPlugin,
    ...frontmatterBlockWidgetGroup({
      parseFrontmatter: config.parseFrontmatter,
    }),
    ...commonBlockWidgetExtensions({
      runQuery: config.runQuery,
      runTasksQuery: config.runTasksQuery,
      onOpenLink: config.onOpenLink,
    }),
    resolveAssetFacet.of(config.resolveAsset),
    openTagFacet.of(config.onOpenTag),
    openExternalLinkFacet.of(config.openExternalLink),
    EMBED_MEDIA_THEME,
    embedMediaPlugin,
    readingLinkHandler(),
    renderModeReading,
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
  ];
}
