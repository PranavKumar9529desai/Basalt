import type { Extension } from "@codemirror/state";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdownLanguage } from "@codemirror/lang-markdown";
import { matchCodeLanguage } from "./syntax/code-languages";
import { windowedMarkdown } from "./syntax/windowed-parser";
import { TASK_CHECKBOX_THEME, taskListPlugin } from "./input/task-list";
import { LIVE_PREVIEW_THEME, livePreviewPlugin } from "./preview/live-preview";
import { codeSyntaxHighlightingExtension } from "./syntax/code-highlight-style";
import { frontmatterBlockWidgetGroup } from "./block-widgets/frontmatter-block";
import { codeCardSpec, CODE_CARD_THEME } from "./block-widgets/code-card-widget";
import { blockWidgetSpecsFacet } from "./block-widgets/registry";
import { readingLinkHandler } from "./preview/links";
import { previewBuildModeFacet, renderModeReading } from "./preview/render-mode";
import type { EditorConfig } from "./types";
import {
  linkTargetKindFacet,
  openExternalLinkFacet,
  openImageLightboxFacet,
  openLinkFacet,
  openTagFacet,
  resolveAssetFacet,
} from "./facets";
import {
  commonBlockWidgetExtensions,
  createEditorExtensionGroups,
} from "./editor-groups";
import { createBasaltGrammar } from "./syntax/registry";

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
interface ReadingSurfaceConfig {
  runQuery?: EditorConfig["runQuery"];
  runTasksQuery?: EditorConfig["runTasksQuery"];
  onOpenLink?: EditorConfig["onOpenLink"];
  onOpenTag?: EditorConfig["onOpenTag"];
  openExternalLink?: EditorConfig["openExternalLink"];
  onHoverLink?: EditorConfig["onHoverLink"];
  onHoverLeave?: EditorConfig["onHoverLeave"];
  onDismissHover?: EditorConfig["onDismissHover"];
  resolveAsset?: EditorConfig["resolveAsset"];
  resolveLinkTargetKind?: EditorConfig["resolveLinkTargetKind"];
  getDrawingSvg?: EditorConfig["getDrawingSvg"];
  parseFrontmatter?: EditorConfig["parseFrontmatter"];
  isFrontmatterCollapsed?: EditorConfig["isFrontmatterCollapsed"];
  setFrontmatterCollapsed?: EditorConfig["setFrontmatterCollapsed"];
  openImageLightbox?: EditorConfig["openImageLightbox"];
  isIndexing?: EditorConfig["isIndexing"];
  isMermaidTrusted?: EditorConfig["isMermaidTrusted"];
  trustMermaidVault?: EditorConfig["trustMermaidVault"];
  // Note-embed capabilities (ADR-0144): the same widget renders in reading
  // mode, so the surface needs the same live-buffer read and link context.
  sourcePath?: EditorConfig["sourcePath"];
  findLinkTarget?: EditorConfig["findLinkTarget"];
  readNoteText?: EditorConfig["readNoteText"];
  resolveSubpath?: EditorConfig["resolveSubpath"];
  openLinkFrom?: EditorConfig["openLinkFrom"];
  openLinkToEdit?: EditorConfig["openLinkToEdit"];
  /** Miniature card thumbnail preset: forces non-interactive reading mode and
   *  stubs heavy async blocks (DQL, tasks, Mermaid) as static placeholders. */
  thumbnail?: boolean;
}

/**
 * Default every source-aware capability to the note this surface renders.
 * A nested surface (note embed, hover preview) overrides `sourcePath` with its
 * own note, so `![[./media.png]]`, relative links and section slicing resolve
 * against the note that wrote them instead of whichever note is active
 * elsewhere. Callbacks that already receive an explicit source keep it.
 */
function sourceScoped(config: ReadingSurfaceConfig): ReadingSurfaceConfig {
  const sourcePath = () => config.sourcePath?.() ?? undefined;
  const scoped = <R>(
    fn: ((target: string, sourcePath?: string) => R) | undefined,
  ): ((target: string, sourcePath?: string) => R) | undefined => {
    if (!fn) return undefined;
    return (target, explicit) => fn(target, explicit ?? sourcePath());
  };
  return {
    ...config,
    resolveAsset: scoped(config.resolveAsset),
    resolveLinkTargetKind: scoped(config.resolveLinkTargetKind),
    getDrawingSvg: scoped(config.getDrawingSvg),
    findLinkTarget: scoped(config.findLinkTarget),
  };
}

function readingCoreExtensions(rawConfig: ReadingSurfaceConfig): Extension[] {
  const config = sourceScoped(rawConfig);
  return [
    TASK_CHECKBOX_THEME,
    taskListPlugin,
    ...frontmatterBlockWidgetGroup({
      parseFrontmatter: config.parseFrontmatter,
      isFrontmatterCollapsed: config.isFrontmatterCollapsed,
      setFrontmatterCollapsed: config.setFrontmatterCollapsed,
    }),
    ...commonBlockWidgetExtensions({
      runQuery: config.runQuery,
      runTasksQuery: config.runTasksQuery,
      onOpenLink: config.onOpenLink,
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
      stubAsyncBlocks: config.thumbnail,
    }),
    // Reading view renders a fenced block as a padded `<pre>` card (Obsidian's
    // reading surface); live preview keeps the line-based code chrome.
    blockWidgetSpecsFacet.of(codeCardSpec),
    CODE_CARD_THEME,
    resolveAssetFacet.of(config.resolveAsset),
    linkTargetKindFacet.of(config.resolveLinkTargetKind),
    openLinkFacet.of(config.onOpenLink),
    openImageLightboxFacet.of(config.openImageLightbox),
    openTagFacet.of(config.onOpenTag),
    openExternalLinkFacet.of(config.openExternalLink),
    readingLinkHandler(),
  ];
}

export function readingExtensions(config: ReadingSurfaceConfig): Extension[] {
  return [
    windowedMarkdown({
      base: markdownLanguage,
      codeLanguages: matchCodeLanguage,
      extensions: createBasaltGrammar(),
    }),
    codeSyntaxHighlightingExtension(),
    ...LIVE_PREVIEW_THEME,
    ...livePreviewPlugin,
    ...readingCoreExtensions(config),
    EditorView.lineWrapping,
    ...(config.thumbnail
      ? [
          previewBuildModeFacet.of("document"),
          renderModeReading,
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
        ]
      : []),
  ];
}

/** Reading-specific extensions only — block widgets (reading config), embed media,
 * link handler, readOnly/editable. Used inside the mode compartment; the shared
 * grammar + live-preview live outside the compartment. */
export function readingModeExtras(config: ReadingSurfaceConfig): Extension[] {
  return [
    ...readingCoreExtensions(config),
    renderModeReading,
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
  ];
}
