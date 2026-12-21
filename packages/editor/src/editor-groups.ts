/**
 * Editor extension GROUPS — the benchmark-facing decomposition of the full
 * production stack (ADR-043 / editorBenchmarkState debug flow). Each group
 * is one concern so the harness can run subsets (isolation mode) and
 * attribute per-keystroke cost precisely.
 */
import { closeBracketsKeymap } from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { matchCodeLanguage } from "./syntax/code-languages";
import { windowedMarkdown } from "./syntax/windowed-parser";
import {
  bracketMatching,
  codeFolding,
  indentOnInput,
} from "@codemirror/language";
import { EditorState, Prec, type Extension } from "@codemirror/state";
import {
  crosshairCursor,
  layer,
  RectangleMarker,
  dropCursor,
  EditorView,
  keymap,
  rectangularSelection,
} from "@codemirror/view";
import { search, searchKeymap } from "@codemirror/search";
import { fencesKeymap } from "./input/fences";
import {
  tableCursorExtension,
  tableNavigationKeymap,
} from "./tables/navigation";
import { outlinerKeymap } from "./input/outliner-keymap";
import { documentStartKeymap } from "./input/document-start";
import { selectAllKeymap } from "./input/select-all";
import { delimiterEngineExtension } from "./input/delimiter-engine";
import { markdownPairDeletionKeymap } from "./input/markdown-pair-deletion";
import { listEditingKeymap } from "./input/list-editing";
import { listRenumberExtension } from "./input/list-renumber";
import { closingDelimiterEnterKeymap } from "./input/closing-delimiter-enter";
import { pasteExtension } from "./input/paste-extension";
import { embedSelectionExtension } from "./input/embed-selection";
import { widgetSelectionOverlayExtension } from "./input/widget-selection-overlay";
import { marqueeSelectionExtension } from "./input/marquee-selection";
import { hybridWidgetDragExtension } from "./input/hybrid-widget-drag";
import { createSuggestionsPlugin } from "./input/suggestions";
import { composerExtension } from "./composer/plugin";
import { editorCapabilitiesExtension } from "./capabilities";
import { TASK_CHECKBOX_THEME } from "./input/task-list";
import { keyRepeatCoalescingExtension } from "./input/key-repeat-coalescing";
import { LIVE_PREVIEW_THEME, livePreviewPlugin } from "./preview/live-preview";
import { foldIndicatorExtension } from "./preview/fold-indicator";
import { foldKeymap } from "./preview/folds";
import { calloutFoldOwnership } from "./preview/callouts";
import {
  DEFAULT_EDITOR_SETTINGS,
  editorSettingsCompartment,
  editorSettingsExtensions,
  type EditorSettings,
} from "./editor-settings";
import { BASE_EDITOR_THEME } from "./styling/base";
import { SEARCH_PANEL_THEME } from "./styling/search-panel";
import { createFindPanel } from "./search/find-panel";
import { findModeField } from "./search/find-state";
import { unfoldOnSearchSelection } from "./search/find-unfold";
import { codeSyntaxHighlightingExtension } from "./syntax/code-highlight-style";
import { clickableLinksPlugin } from "./syntax/wiki-links";
import { linkHoverPlugin } from "./syntax/link-hover-plugin";
import { clickableTagsPlugin } from "./syntax/tags";
import { createBasaltGrammar } from "./syntax/registry";
import { frontmatterBlockWidgetGroup } from "./block-widgets/frontmatter-block";
import {
  htmlBlockSpec,
  HTML_BLOCK_THEME,
} from "./block-widgets/html-block";
import { builtinBlockLanguages } from "./syntax/block-languages";
import { thumbnailBlockStubExtensions } from "./block-widgets/thumbnail-stubs";
import {
  tableBlockSpec,
  TABLE_BLOCK_THEME,
} from "./block-widgets/table-widget";
import { mathBlockSpec } from "./block-widgets/math-widget";
import { MATH_WIDGET_THEME } from "./block-widgets/math-theme";
import { mediaBlockSpec, MEDIA_WIDGET_THEME } from "./block-widgets/media-widget";
import { wikilinkPreviewSpec } from "./block-widgets/wikilink-preview-widget";
import { HTML_CARD_THEME } from "./preview/html-card";
import {
  drawingBlockSpec,
  DRAWING_WIDGET_THEME,
} from "./block-widgets/drawing-widget";
import {
  noteEmbedBlockSpec,
  NOTE_EMBED_THEME,
} from "./block-widgets/note-embed-widget";
import { tableRawModeField } from "./block-widgets/table-state";
import { CODE_TOGGLE_BUTTON_THEME } from "./block-widgets/code-toggle-button";
import {
  blockHostFacet,
  blockWidgetKernel,
  blockWidgetSpecsFacet,
  type BlockHost,
} from "./block-widgets/registry";
import type { EditorConfig } from "./types";
import {
  linkTargetKindFacet,
  openImageLightboxFacet,
  materializeRemoteImageFacet,
  openLinkFacet,
  resolveAssetFacet,
  spellcheckLookupFacet,
} from "./facets";
import { insertHostFacet } from "./insert/host";

/** The ONE grammar list for the editor (ADR-026) — base snapshot, folded from
 * the syntax registry's manifests at module load. Editor builders call
 * `createBasaltGrammar()` afresh per creation instead, so plugin manifests and
 * fence tags registered at runtime are included. This snapshot is kept for
 * consumers that need the built-in-only list. */
export const basaltMarkdownExtensions = /*#__PURE__*/ createBasaltGrammar();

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
  /** Typing helpers: close brackets, Enter-based code fences. */
  input: Extension[];
  /** Live-preview mark hiding (headings, bold, …). */
  livePreview: Extension[];
  /** Wikilink/tag autocomplete suggestions. */
  suggestions: Extension[];
  /** Clickable link hover/click handling. */
  links: Extension[];
  /** Block widgets (ADR-015 rule 14): the inline Properties panel et al. Rendered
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
export function commonBlockWidgetExtensions(
  config: Pick<
    EditorConfig,
    | "runQuery"
    | "onOpenLink"
    | "runTasksQuery"
    | "onToggleTask"
    | "onEditTask"
    | "resolveAsset"
    | "getDrawingSvg"
    | "resolveLinkTargetKind"
    | "isIndexing"
    | "isMermaidTrusted"
    | "trustMermaidVault"
    | "sourcePath"
    | "findLinkTarget"
    | "readNoteText"
    | "resolveSubpath"
    | "openLinkFrom"
    | "openLinkToEdit"
    | "openExternalLink"
    | "onOpenTag"
    | "onHoverLink"
    | "onHoverLeave"
    | "onDismissHover"
  > & {
    stubAsyncBlocks?: boolean;
  } = {},
): Extension[] {
  // One capability bundle for every spec in this group. Frontmatter deps are
  // contributed by `frontmatterBlockWidgetGroup`; the facet merges both.
  const host: BlockHost = {
    runQuery: config.stubAsyncBlocks ? undefined : config.runQuery,
    runTasksQuery: config.stubAsyncBlocks ? undefined : config.runTasksQuery,
    openLink: config.onOpenLink,
    onToggleTask: config.onToggleTask,
    onEditTask: config.onEditTask,
    resolveAsset: config.resolveAsset,
    getDrawingSvg: config.getDrawingSvg,
    linkTargetKind: config.resolveLinkTargetKind,
    isIndexing: config.isIndexing,
    isMermaidTrusted: config.isMermaidTrusted,
    trustMermaidVault: config.trustMermaidVault,
    sourcePath: config.sourcePath,
    findLinkTarget: config.findLinkTarget,
    readNoteText: config.readNoteText,
    resolveSubpath: config.resolveSubpath,
    openLinkFrom: config.openLinkFrom,
    openLinkToEdit: config.openLinkToEdit,
    openTag: config.onOpenTag,
    openExternalLink: config.openExternalLink,
    onHoverLink: config.onHoverLink,
    onHoverLeave: config.onHoverLeave,
    onDismissHover: config.onDismissHover,
  };
  const blockLanguageExtensions = config.stubAsyncBlocks
    ? thumbnailBlockStubExtensions()
    : builtinBlockLanguages().flatMap((language) => [
        blockWidgetSpecsFacet.of(language.spec),
        language.widget.theme,
      ]);
  const exts: Extension[] = [
    // Sanitized HTML block widget + its theme.
    blockWidgetSpecsFacet.of(htmlBlockSpec),
    HTML_BLOCK_THEME,
    // Table block widget — renders markdown tables as rich <table> HTML.
    blockWidgetSpecsFacet.of(tableBlockSpec),
    TABLE_BLOCK_THEME,
    tableRawModeField,
    CODE_TOGGLE_BUTTON_THEME,
    // Query and diagram widgets come from the block-language descriptors: the
    // same list feeds both editor surfaces. They are registered unconditionally
    // — on a surface that omits the runner, `fetch` returns null, the widget
    // mounts in the idle state and shows its "engine not available"
    // presentation. Gating on the capability would leave raw fences on
    // canvas/embed surfaces, the regression ADR-099 §4 forbids. Thumbnail mode
    // swaps in static stubs to skip async IPC queries on scrolling card grids.
    ...blockLanguageExtensions,
    blockWidgetSpecsFacet.of(mathBlockSpec),
    MATH_WIDGET_THEME,
    // Media embeds (image/audio/video/pdf): rendered media with beside-source
    // preview while the caret reveals the source, one chrome with source+zoom.
    blockWidgetSpecsFacet.of(mediaBlockSpec),
    MEDIA_WIDGET_THEME,
    blockWidgetSpecsFacet.of(wikilinkPreviewSpec),
    HTML_CARD_THEME,
    // Drawing embeds (`![[drawing]]` → rendered SVG) + theme. Registered only
    // when the host can resolve an SVG; otherwise `claim` has no way to
    // decline and the embed handler's link chip would be replaced by an idle
    // widget.
    ...(config.getDrawingSvg
      ? [
          blockWidgetSpecsFacet.of(drawingBlockSpec),
          DRAWING_WIDGET_THEME,
        ]
      : []),
    // Note embeds claim last: media, drawing and HTML keep their widgets, and
    // `claim` declines every surface without note-read/resolve capabilities.
    blockWidgetSpecsFacet.of(noteEmbedBlockSpec),
    NOTE_EMBED_THEME,
    blockHostFacet.of(host),
    blockWidgetKernel,
  ];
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
  const settings: EditorSettings = {
    ...DEFAULT_EDITOR_SETTINGS,
    ...config.settings,
  };
  const themeStack: Extension[] = [];
  if (themeExtensions) themeStack.push(...themeExtensions);
  if (includeDefaultTheme) {
    themeStack.push(BASE_EDITOR_THEME);
  }
  return {
    base: [
      windowedMarkdown({
        base: markdownLanguage,
        codeLanguages: matchCodeLanguage,
        extensions: createBasaltGrammar(),
      }),
      ...themeStack,
      EditorView.lineWrapping,
      // Undo/redo history — shared by edit AND reading mode so it survives
      // mode switches and tab swaps (state is cached per note). CM6 has no
      // undo by default; history() must be installed explicitly (same as
      // Obsidian, which bundles history + historyKeymap in its CM6 config).
      history(),
      // Section and block folding (headings, lists, codeblocks, callouts).
      // The indicator + atomic ranges + unfold-on-edit live here, not in the
      // edit-only group, so reading mode gets the same fold affordances.
      codeFolding(),
      ...foldIndicatorExtension,
      // A callout header's fold belongs to its rendered `±`, not to generic
      // chrome (chevron / fold-all). Body lines keep normal fold behaviour.
      calloutFoldOwnership,
      keymap.of(foldKeymap),
      // Find & Replace (Cmd+F / Cmd+H): panel lives outside the mode
      // compartment so it works in edit AND reading mode. The engine is
      // @codemirror/search; only its panel UI is replaced.
      findModeField,
      unfoldOnSearchSelection,
      search({ top: true, createPanel: createFindPanel }),
      // Shared by edit AND reading mode: the input group is swapped out in
      // reading mode, which would otherwise drop F3 / Mod-G / Escape.
      keymap.of(searchKeymap),
      SEARCH_PANEL_THEME,
      // Primary selection stays native; only secondary ranges pay for overlay geometry.
      EditorState.allowMultipleSelections.of(true),
      layer({
        above: false,
        class: "cm-selectionLayer",
        update: (update) => update.docChanged || update.selectionSet || update.viewportChanged,
        markers: (view) => view.state.selection.ranges
          .filter((range) => range !== view.state.selection.main && !range.empty)
          .flatMap((range) => RectangleMarker.forRange(view, "cm-selectionBackground", range)),
      }),
      layer({
        above: true,
        class: "cm-cursorLayer",
        update: (update) => update.docChanged || update.selectionSet || update.viewportChanged,
        markers: (view) => view.state.selection.ranges
          .filter((range) => range !== view.state.selection.main && range.empty)
          .flatMap((range) => RectangleMarker.forRange(view, "cm-cursor cm-cursor-secondary", range)),
      }),
      dropCursor(),
      // Owns the measure pass for `EditorCapabilities.trackRange` (composer
      // anchors). In `base` because every editor surface that can host an
      // overlay needs it, in both render modes.
      editorCapabilitiesExtension,
      ...(config.spellcheckLookup
        ? [spellcheckLookupFacet.of(config.spellcheckLookup)]
        : []),
    ],
    syntax: [codeSyntaxHighlightingExtension()],
    input: [
      keyRepeatCoalescingExtension,
      delimiterEngineExtension,
      // Commits an auto-inserted closing run on the current line. Highest
      // precedence so it runs ahead of the list/quote Enter continuation;
      // this binding declines outside its narrow condition, so it costs the
      // other Enter handlers nothing.
      Prec.highest(keymap.of(closingDelimiterEnterKeymap)),
      // Two-step Select All (Mod-a): the note body first, the whole file
      // including the hidden Properties block on the second press. Highest so
      // it runs ahead of `defaultKeymap`'s one-step `selectAll`.
      Prec.highest(keymap.of(selectAllKeymap)),
      editorSettingsCompartment.of(editorSettingsExtensions(settings)),
      bracketMatching(),
      indentOnInput(),
      rectangularSelection(),
      crosshairCursor(),
      // Keymap hierarchy (ordered by precedence):
      // 1. Enter-based code fence sealing (fencesKeymap)
      // 2. Table cell navigation (tableNavigationKeymap: Tab/Shift-Tab/Enter in tables)
      // 3. Outliner list operations (outlinerKeymap: Tab/Shift-Tab/Mod-Shift-Arrows/Alt-Arrows/Mod-Enter in lists)
      // 4. Multi-character markdown pair deletion (markdownPairDeletionKeymap: Backspace in **|**, ~~|~~, ==|==)
      // 5. Paired bracket deletion (closeBracketsKeymap)
      // 6. Undo/redo history (historyKeymap)
      // 7. Basalt list and quote editing (listEditingKeymap: Enter/Shift-Enter
      //    continuation, Backspace marker removal, Smart Home)
      // 8. Document start (Ctrl/Cmd-Home) stops at the note body, not inside
      //    the hidden frontmatter block.
      // 9. Synchronous in-memory deletion & movement (defaultKeymap: prevents native contenteditable hold-backspace backlog, ADR-012 §5)
      // 10. Tab/Shift-Tab indentation outside tables (indentWithTab)
      keymap.of([
        ...fencesKeymap,
        ...tableNavigationKeymap,
        ...outlinerKeymap,
        ...markdownPairDeletionKeymap,
        ...closeBracketsKeymap,
        ...historyKeymap,
        ...listEditingKeymap,
        ...documentStartKeymap,
        ...defaultKeymap,
        indentWithTab,
      ]),
      // Reactive ordered-list renumbering: every document change (Enter, Tab,
      // Shift-Tab, move, delete, list toggles) replans the numbered runs it
      // touched and rewrites only the digits.
      listRenumberExtension,
      insertHostFacet.of({
        pickImage: config.pickImage,
        saveImage: config.onPasteImage,
      }),
      pasteExtension({
        onPasteImage: config.onPasteImage,
        onPasteHtml: config.onPasteHtml,
        onPasteLanded: config.onPasteLanded,
        onPasteFile: config.onPasteFile,
        urlLinkFormatter: config.urlLinkFormatter,
        getPasteMode: config.getPasteMode,
        onAmbiguousPaste: config.onAmbiguousPaste,
      }),
      ...(config.onTableCursorChange
        ? [tableCursorExtension(config.onTableCursorChange)]
        : []),
      composerExtension({
        onComposerStep: config.onComposerStep,
        onComposerClose: config.onComposerClose,
      }),
      // Embed keyboard interaction: edge selection, field editing, resize,
      // open. Selection is CodeMirror's native raw-span selection (ADR-0142),
      // so delete/copy/cut/typing/undo use the editor's own keymaps. Edit mode
      // only — reading mode has no source to edit.
      embedSelectionExtension,
      // Universal widget selection overlay (ADR-0142): live render mode only.
      widgetSelectionOverlayExtension,
      // Empty-space / non-interactive-widget marquee selection (ADR-0142):
      // live mode only. Registered before the hybrid text-origin drag so its
      // capture listeners own an empty-surface gesture first.
      marqueeSelectionExtension,
      // Hybrid text-origin drag across block widgets (ADR-0142): live mode only.
      hybridWidgetDragExtension,
    ],
    livePreview: [
      TASK_CHECKBOX_THEME,
      LIVE_PREVIEW_THEME,
      livePreviewPlugin,
      // Live-preview embeds resolve to real media off the caret's line
      // (ADR-084 part C); the reading-mode path re-feeds this inside
      // the mode compartment.
      resolveAssetFacet.of(config.resolveAsset),
      // Remote `![](https://…)` images render as a chip; only this explicit
      // gesture may fetch, and it never happens during decoration.
      materializeRemoteImageFacet.of(config.materializeRemoteImage),
      linkTargetKindFacet.of(config.resolveLinkTargetKind),
      openLinkFacet.of(config.onOpenLink),
      openImageLightboxFacet.of(config.openImageLightbox),
    ],
    suggestions: [
      createSuggestionsPlugin(
        onFetchLinks,
        onFetchTags,
        config.onFetchNoteOutline,
      ),
    ],
    links: [
      clickableLinksPlugin(onOpenLink),
      clickableTagsPlugin(config.onOpenTag),
      linkHoverPlugin({
        onHoverLink: config.onHoverLink,
        onHoverLeave: config.onHoverLeave,
        onDismissHover: config.onDismissHover,
      }),
    ],
    blockWidgets: [
      ...frontmatterBlockWidgetGroup({
        parseFrontmatter: config.parseFrontmatter,
        editFrontmatter: config.editFrontmatter,
        onFetchTags: onFetchTags,
        onFetchLinks: onFetchLinks,
        isFrontmatterCollapsed: config.isFrontmatterCollapsed,
        setFrontmatterCollapsed: config.setFrontmatterCollapsed,
      }),
      ...commonBlockWidgetExtensions({
        runQuery: config.runQuery,
        runTasksQuery: config.runTasksQuery,
        onOpenLink: config.onOpenLink,
        onToggleTask: config.onToggleTask,
        onEditTask: config.onEditTask,
        resolveAsset: config.resolveAsset,
        getDrawingSvg: config.getDrawingSvg,
        resolveLinkTargetKind: config.resolveLinkTargetKind,
        isIndexing: config.isIndexing,
        isMermaidTrusted: config.isMermaidTrusted,
        trustMermaidVault: config.trustMermaidVault,
        sourcePath: config.sourcePath,
        findLinkTarget: config.findLinkTarget,
        readNoteText: config.readNoteText,
        resolveSubpath: config.resolveSubpath,
        openLinkFrom: config.openLinkFrom,
        openLinkToEdit: config.openLinkToEdit,
        openExternalLink: config.openExternalLink,
        onOpenTag: config.onOpenTag,
        onHoverLink: config.onHoverLink,
        onHoverLeave: config.onHoverLeave,
        onDismissHover: config.onDismissHover,
      }),
    ],
  };
}
