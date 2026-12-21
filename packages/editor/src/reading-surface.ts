/**
 * Reading-mode extension stack (ADR-022), kept out of the editor entry module
 * so note-embed surfaces can mount the same reading surface without an import
 * cycle back to `editor.ts`.
 */
import { markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { matchCodeLanguage } from "./syntax/code-languages";
import { windowedMarkdown } from "./syntax/windowed-parser";
import { TASK_CHECKBOX_THEME } from "./input/task-list";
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
import { commonBlockWidgetExtensions } from "./block-widgets/common";
import { createBasaltGrammar } from "./syntax/registry";

export interface ReadingSurfaceConfig {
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

function readingCoreExtensions(
  rawConfig: ReadingSurfaceConfig,
  extraBlockWidgets: Extension[],
): Extension[] {
  const config = sourceScoped(rawConfig);
  return [
    TASK_CHECKBOX_THEME,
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
    ...extraBlockWidgets,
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

export function readingExtensions(
  config: ReadingSurfaceConfig,
  extraBlockWidgets: Extension[] = [],
): Extension[] {
  return [
    windowedMarkdown({
      base: markdownLanguage,
      codeLanguages: matchCodeLanguage,
      extensions: createBasaltGrammar(),
    }),
    codeSyntaxHighlightingExtension(),
    ...LIVE_PREVIEW_THEME,
    ...livePreviewPlugin,
    ...readingCoreExtensions(config, extraBlockWidgets),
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
export function readingModeExtras(
  config: ReadingSurfaceConfig,
  extraBlockWidgets: Extension[] = [],
): Extension[] {
  return [
    ...readingCoreExtensions(config, extraBlockWidgets),
    renderModeReading,
    EditorState.readOnly.of(true),
    EditorView.editable.of(false),
  ];
}
