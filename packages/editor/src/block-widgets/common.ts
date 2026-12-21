/**
 * Shared registration for the block widgets that are safe to include in any
 * reading/live surface (HTML, table, block languages, math, media, drawing)
 * plus their themes. Note embeds register separately at the editor entry so
 * the nested reading surface does not import the editor entry module.
 */
import type { Extension } from "@codemirror/state";
import type { EditorConfig } from "../types";
import { thumbnailBlockStubExtensions } from "./thumbnail-stubs";
import { tableBlockSpec, TABLE_BLOCK_THEME } from "./table-widget";
import { mathBlockSpec } from "./math-widget";
import { MATH_WIDGET_THEME } from "./math-theme";
import { mediaBlockSpec, MEDIA_WIDGET_THEME } from "./media-widget";
import { HTML_CARD_THEME } from "../preview/html-card";
import { drawingBlockSpec, DRAWING_WIDGET_THEME } from "./drawing-widget";
import { htmlBlockSpec, HTML_BLOCK_THEME } from "./html-block";
import { editSessionField } from "../preview/edit-session";
import { CODE_TOGGLE_BUTTON_THEME } from "./code-toggle-button";
import { builtinBlockLanguages } from "../syntax/block-languages";
import {
  blockHostFacet,
  blockWidgetKernel,
  blockWidgetSpecsFacet,
  type BlockHost,
} from "./registry";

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
  return [
    // Sanitized HTML block widget + its theme.
    blockWidgetSpecsFacet.of(htmlBlockSpec),
    HTML_BLOCK_THEME,
    // Table block widget — renders markdown tables as rich <table> HTML.
    blockWidgetSpecsFacet.of(tableBlockSpec),
    TABLE_BLOCK_THEME,
    editSessionField,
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
    blockHostFacet.of(host),
    blockWidgetKernel,
  ];
}
