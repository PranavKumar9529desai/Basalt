/**
 * Editor extension GROUPS — the benchmark-facing decomposition of the full
 * production stack (ADR-020 / editorBenchmarkState debug flow). Each group
 * is one concern so the harness can run subsets (isolation mode) and
 * attribute per-keystroke cost precisely.
 */
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownKeymap, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import {
  bracketMatching,
  codeFolding,
  foldKeymap,
  indentOnInput,
} from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightSpecialChars,
  keymap,
  rectangularSelection,
} from "@codemirror/view";
import { search } from "@codemirror/search";
import { fencesKeymap } from "./input/fences";
import { tableNavigationKeymap } from "./input/table-navigation";
import { tableCursorExtension } from "./input/table-cursor";
import { pasteExtension } from "./input/paste-extension";
import { EMBED_MEDIA_THEME } from "./input/embed-media";
import {
  createSuggestionsPlugin,
  SUGGESTIONS_THEME,
} from "./input/suggestions";
import { TASK_CHECKBOX_THEME, taskListPlugin } from "./input/task-list";
import { LIVE_PREVIEW_THEME, livePreviewPlugin } from "./preview/live-preview";
import { BASE_EDITOR_THEME } from "./styling/base";
import { SEARCH_PANEL_THEME } from "./styling/search-panel";
import { codeSyntaxHighlightingExtension } from "./syntax/code-highlight-style";
import {
  clickableLinksPlugin,
  wikilinkHoverTooltip,
} from "./syntax/wiki-links";
import { clickableTagsPlugin } from "./syntax/tags";
import { createBasaltGrammar } from "./syntax/registry";
import { frontmatterBlockWidgetGroup } from "./block-widgets/frontmatter-block";
import {
  htmlBlockSpec,
  HTML_BLOCK_THEME,
  ensureTypographyStyle,
} from "./block-widgets/html-block";
import {
  dqlBlockSpec,
  DQL_WIDGET_THEME,
  runQueryFacet,
} from "./block-widgets/dql-widget";
import { openLinkFacet } from "./block-widgets/query-facets";
import {
  taskQueryBlockSpec,
  TASK_WIDGET_THEME,
  getTasksQueryFacet,
  onToggleTaskFacet,
  onEditTaskFacet,
} from "./block-widgets/task-query-widget";
import {
  tableBlockSpec,
  TABLE_BLOCK_THEME,
} from "./block-widgets/table-widget";
import {
  mermaidBlockSpec,
  defaultMermaidTheme,
} from "./block-widgets/mermaid-widget";
import { MERMAID_WIDGET_THEME } from "./block-widgets/mermaid-theme";
import { mathBlockSpec } from "./block-widgets/math-widget";
import { MATH_WIDGET_THEME } from "./block-widgets/math-theme";
import {
  drawingBlockSpec,
  DRAWING_WIDGET_THEME,
} from "./block-widgets/drawing-widget";
import { tableRawModeField } from "./block-widgets/table-state";
import { embedRawModeField } from "./input/embed-state";
import { CODE_TOGGLE_BUTTON_THEME } from "./block-widgets/code-toggle-button";
import {
  blockWidgetSpecsFacet,
  type BlockWidgetSpec,
} from "./block-widgets/registry";
import type { EditorConfig } from "./types";
import { resolveAssetFacet, drawingSvgFacet } from "./facets";

/** The ONE grammar list for the editor (ADR-033) — base snapshot, folded from
 * the syntax registry's manifests at module load. Editor builders call
 * `createBasaltGrammar()` afresh per creation instead, so plugin manifests and
 * fence tags registered at runtime are included. This snapshot is kept for
 * consumers that need the built-in-only list. */
export const basaltMarkdownExtensions = createBasaltGrammar();

/**
 * Editor extensions grouped by concern, so the benchmark harness can run
 * against subsets (extension isolation mode) and attribute per-keystroke
 * cost to a specific group.
 */
export interface EditorExtensionGroups {
  /** Irreducible floor: markdown language + grammar extensions + theme + wrapping. */
  base: Extension[];
  /** Code block syntax highlighting. */
  syntax: Extension[];
  /** Typing helpers: task checkboxes, close brackets, Enter-based code fences. */
  input: Extension[];
  /** Live-preview mark hiding (headings, bold, …). */
  livePreview: Extension[];
  /** Wikilink/tag autocomplete suggestions. */
  suggestions: Extension[];
  /** Clickable link hover/click handling. */
  links: Extension[];
  /** Block widgets (ADR-022 rule 14): the inline Properties panel et al. Rendered
   * from live-preview's single walk; this group supplies specs + injected deps. */
  blockWidgets: Extension[];
}

/**
 * Shared registration for the HTML/table/DQL/tasks block widgets plus their
 * themes. Each block widget registers a spec (via `blockWidgetSpecsFacet.of`)
 * and a base theme. When a `runQuery`/`onOpenLink`/`runTasksQuery` config is
 * supplied, the live-query widgets and dependency facets are included (skip
 * for read-only preview panes).
 */
export function commonBlockWidgetExtensions(config?: {
  runQuery?: EditorConfig["runQuery"];
  onOpenLink?: EditorConfig["onOpenLink"];
  runTasksQuery?: EditorConfig["runTasksQuery"];
  onToggleTask?: EditorConfig["onToggleTask"];
  onEditTask?: EditorConfig["onEditTask"];
}): Extension[] {
  const exts: Extension[] = [
    // Sanitized HTML block widget + its theme.
    blockWidgetSpecsFacet.of(htmlBlockSpec as BlockWidgetSpec),
    HTML_BLOCK_THEME,
    // Table block widget — renders markdown tables as rich <table> HTML.
    blockWidgetSpecsFacet.of(tableBlockSpec as BlockWidgetSpec),
    TABLE_BLOCK_THEME,
    tableRawModeField,
    embedRawModeField,
    CODE_TOGGLE_BUTTON_THEME,
    // Mermaid diagram block widget + theme + default dark theme facet
    blockWidgetSpecsFacet.of(mermaidBlockSpec as BlockWidgetSpec),
    MERMAID_WIDGET_THEME,
    defaultMermaidTheme,
    // Math (KaTeX) block widget + theme
    blockWidgetSpecsFacet.of(mathBlockSpec as BlockWidgetSpec),
    MATH_WIDGET_THEME,
    // Drawing embeds (`![[drawing]]` → rendered SVG) + theme
    blockWidgetSpecsFacet.of(drawingBlockSpec as BlockWidgetSpec),
    DRAWING_WIDGET_THEME,
  ];
  if (config?.runQuery || config?.onOpenLink) {
    // DQL query block widget — renders ```dql code blocks as live table/list/task views.
    exts.push(
      blockWidgetSpecsFacet.of(dqlBlockSpec as BlockWidgetSpec),
      DQL_WIDGET_THEME,
    );
    exts.push(runQueryFacet.of(config.runQuery));
    exts.push(openLinkFacet.of(config.onOpenLink));
  }
  if (config?.runTasksQuery) {
    // Task query block widget — renders ```tasks code blocks as live task lists.
    exts.push(
      blockWidgetSpecsFacet.of(taskQueryBlockSpec as BlockWidgetSpec),
      TASK_WIDGET_THEME,
    );
    exts.push(getTasksQueryFacet.of(config.runTasksQuery));
    if (config.onToggleTask) {
      exts.push(onToggleTaskFacet.of(config.onToggleTask));
    }
    if (config.onEditTask) {
      exts.push(onEditTaskFacet.of(config.onEditTask));
    }
  }
  return exts;
}

export function createEditorExtensionGroups(
  config: EditorConfig,
): EditorExtensionGroups {
  const {
    onFetchLinks,
    onFetchTags,
    onOpenLink,
    themeExtensions,
    includeDefaultTheme = true,
  } = config;
  // Inject HTML typography CSS (.sat-html + .cm-content) once per editor creation.
  // Covers both block widgets and inline HTML elements rendered by the browser.
  ensureTypographyStyle();

  const themeStack: Extension[] = [];
  if (themeExtensions) themeStack.push(...themeExtensions);
  if (includeDefaultTheme) {
    themeStack.push(BASE_EDITOR_THEME);
  }
  return {
    base: [
      markdown({
        base: markdownLanguage,
        codeLanguages: languages,
        extensions: createBasaltGrammar(),
      }),
      ...themeStack,
      EditorView.lineWrapping,
      // Undo/redo history — shared by edit AND reading mode so it survives
      // mode switches and tab swaps (state is cached per note). CM6 has no
      // undo by default; history() must be installed explicitly (same as
      // Obsidian, which bundles history + historyKeymap in its CM6 config).
      history(),
      // Section and block folding (headings, lists, codeblocks, callouts)
      codeFolding(),
      // Find & Replace (Cmd+F / Cmd+H): panel lives outside the mode
      // compartment so it works in edit AND reading mode.
      search({ top: true }),
      SEARCH_PANEL_THEME,
      // Invisible and control character guard (Obsidian CM6 parity)
      highlightSpecialChars(),
      // Multi-selection & simulated DOM selection (Obsidian CM6 parity):
      // draws selection via absolute DOM layers (.cm-selectionBackground)
      // preventing browser native selection glitches across custom widgets and tables,
      // and dropCursor draws an insertion marker when dragging text.
      EditorState.allowMultipleSelections.of(true),
      drawSelection(),
      dropCursor(),
    ],
    syntax: [codeSyntaxHighlightingExtension()],
    input: [
      TASK_CHECKBOX_THEME,
      taskListPlugin,
      closeBrackets(),
      bracketMatching(),
      indentOnInput(),
      rectangularSelection(),
      crosshairCursor(),
      keymap.of(fencesKeymap),
      keymap.of(tableNavigationKeymap),
      keymap.of(foldKeymap),
      // Ctrl+Z undo / Ctrl+Shift+Z (or Ctrl+Y) redo — the exact keymap
      // Obsidian bundles (`historyKeymap` from @codemirror/commands). Lives
      // in the input group so it applies to edit mode; reading mode delegates
      // to the edit mode's history field, which survives mode switches
      // because the EditorState is cached per note.
      keymap.of(historyKeymap),
      // Markdown list continuation and deletion (Obsidian parity: Enter on list
      // continues list, Enter on empty bullet clears it, Backspace on bullet unindents).
      keymap.of(markdownKeymap),
      // Standard keymaps: closeBracketsKeymap (Backspace deletes paired brackets),
      // followed by defaultKeymap (Backspace -> deleteCharBackward, Delete -> deleteCharForward,
      // Mod-Backspace -> deleteGroupBackward, cursor movement, Enter, etc.) and indentWithTab.
      // Without defaultKeymap, Backspace on keydown is unprevented and falls through
      // to WebKit's native contenteditable handler, creating a severe backlog in WebKit's
      // event queue during key repeat (holding Backspace causes lag/overshoot after release, ADR-040 §5).
      keymap.of([...closeBracketsKeymap, ...defaultKeymap, indentWithTab]),
      pasteExtension({
        onPasteImage: config.onPasteImage,
        onPasteHtml: config.onPasteHtml,
        onPasteFile: config.onPasteFile,
        urlLinkFormatter: config.urlLinkFormatter,
        getPasteMode: config.getPasteMode,
        onAmbiguousPaste: config.onAmbiguousPaste,
      }),
      ...(config.onTableCursorChange
        ? [tableCursorExtension(config.onTableCursorChange)]
        : []),
    ],
    livePreview: [
      LIVE_PREVIEW_THEME,
      EMBED_MEDIA_THEME,
      livePreviewPlugin,
      // Live-preview embeds resolve to real media off the caret's line
      // (ADR-034 part C); the reading-mode path re-feeds this inside
      // the mode compartment.
      resolveAssetFacet.of(config.resolveAsset),
      drawingSvgFacet.of(config.getDrawingSvg),
    ],
    suggestions: [
      SUGGESTIONS_THEME,
      createSuggestionsPlugin(onFetchLinks, onFetchTags),
    ],
    links: [
      clickableLinksPlugin(onOpenLink),
      clickableTagsPlugin(config.onOpenTag),
      wikilinkHoverTooltip(config.onFetchPreview),
    ],
    blockWidgets: [
      ...frontmatterBlockWidgetGroup({
        parseFrontmatter: config.parseFrontmatter,
        editFrontmatter: config.editFrontmatter,
        onFetchTags: onFetchTags,
        onFetchLinks: onFetchLinks,
      }),
      ...commonBlockWidgetExtensions({
        runQuery: config.runQuery,
        runTasksQuery: config.runTasksQuery,
        onOpenLink: config.onOpenLink,
        onToggleTask: config.onToggleTask,
        onEditTask: config.onEditTask,
      }),
    ],
  };
}
