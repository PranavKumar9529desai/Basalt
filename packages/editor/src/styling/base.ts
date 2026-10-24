import { syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { defaultHighlightStyleOverride } from "./highlight-override";

const baseTheme = EditorView.theme({
  // NOTE: `&` (cm-editor) and .cm-scroller heights are managed by
  // @uiw/react-codemirror's internal theme (height="100%" prop).
  // We only set styles that are NOT conflicting with that.
  "&": {
    height: "100%",
    width: "100%",
    flex: "1 1 0%",
    backgroundColor: "transparent",
    fontSize: "var(--sat-editor-font-size, 16px)",
    fontFamily: "var(--sat-font-sans)",
    fontOpticalSizing: "auto",
    fontFeatureSettings: '"cv01", "ss01"',
    // Layout boundary: prevents editor line geometry/measurement reflows from bubbling up
    // to the parent split-panes, dock, ribbon, or status-bar.
    contain: "layout style",
    // Fast text shaping: disables costly algorithmic synthetic bold/italic transformations.
    fontSynthesis: "none",
  },
  // CM's base theme paints gutters with a light `#f5f5f5` unless the editor
  // carries its `cm-dark` class (we don't). Wiring `lineNumbers()` therefore
  // exposed a white strip in the dark editor. Theme both variants explicitly
  // with the app's tokens so the gutter never depends on CM's light default.
  "&.cm-light .cm-gutters, &.cm-dark .cm-gutters, .cm-gutters": {
    backgroundColor: "transparent !important",
    color: "var(--sat-text-muted)",
    border: "none",
    // Obsidian's exact gutter spacing: `margin-inline-end:
    // var(--file-folding-offset)` with the default 24px offset.
    marginInlineEnd: "var(--sat-editor-gutter-gap, 24px)",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    padding: "0 12px 0 0",
    minWidth: "2.5ch",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "transparent",
    color: "var(--sat-text-secondary)",
  },
  ".cm-scroller": {
    height: "100%",
    width: "100%",
    overflowY: "auto",
    overflowX: "hidden",
    scrollbarWidth: "thin",
    scrollbarColor: "var(--sat-layout-divider) transparent",
    // Obsidian file-margins: 32px padding with stable scrollbar gutter
    padding: "32px",
    scrollbarGutter: "stable",
    fontFamily: "var(--sat-font-prose, var(--sat-font-sans))",
  },
  // Scroller-injected inline title (ADR-016). The scroller MUST keep CM's
  // row layout: gutters and content are siblings. Turning it into a column
  // makes the gutter a full-height block between the title and the content —
  // exactly the gap that appeared once line numbers were enabled.
  // Instead, wrap the title onto its own full-width flex line; the gutter and
  // content stay side-by-side on the next line, centered as a group.
  "&[data-basalt-title] .cm-scroller": {
    flexDirection: "row",
    flexWrap: "wrap",
    alignContent: "flex-start",
    justifyContent: "center",
  },
  "&[data-basalt-title] .cm-content": {
    marginInline: "0",
    flex: "0 0 auto",
  },
  "&[data-basalt-title] .cm-gutters": {
    height: "auto",
    alignSelf: "stretch",
  },
  ".cm-scroller-title": {
    flex: "0 0 auto",
    width: "100%",
    maxWidth: "var(--sat-editor-readable-width, 700px)",
    marginInline: "auto",
    boxSizing: "border-box",
    marginBottom: "var(--sat-editor-property-title-gap, 0.5em)",
  },
  // Title row on its own line. The asymmetric padding keeps the title's left
  // edge aligned with the content column once the gutter sits to its left.
  "&[data-basalt-title] .cm-scroller > .cm-scroller-title": {
    flex: "0 0 100%",
    width: "100%",
    maxWidth: "none",
    margin: "0",
    // +28px = half of (gutter width + 24px gutter gap), so the title's text
    // edge still lines up with the content column beside the gutter.
    paddingInline:
      "max(0px, calc((100% - var(--sat-editor-readable-width, 700px)) / 2 + 28px)) max(0px, calc((100% - var(--sat-editor-readable-width, 700px)) / 2 - 28px))",
  },
  ".cm-content": {
    fontFamily: "inherit",
    width: "100%",
    maxWidth: "var(--sat-editor-readable-width, 700px)",
    marginInline: "auto",
    flex: "0 0 auto",
    caretColor: "var(--sat-editor-caret, var(--sat-text-primary))",
    padding: "0",
  },
  ".cm-line": {
    lineHeight: "var(--sat-editor-line-height, 1.6)",
    maxWidth: "var(--sat-editor-readable-width, 700px)",
    padding: "0",
  },
  ".cm-line.HyperMD-table-row, .cm-table-widget, .cm-table-block": {
    maxWidth: "100%",
  },
  ".cm-table-widget, .cm-table-block, .cm-math-block, .cm-mermaid-container": {
    contain: "layout style",
  },
  ".cm-selectionLayer": {
    zIndex: "1 !important",
    pointerEvents: "none",
  },
  ".cm-cursorLayer": {
    zIndex: "2 !important",
  },
  ".cm-scroller-title button, .cm-scroller-title input": {
    fontSize: "var(--sat-editor-title-size, 2em)",
    fontWeight: "var(--sat-editor-title-weight, 700)",
    lineHeight: "var(--sat-editor-title-line-height, 1.15)",
    letterSpacing: "var(--sat-editor-title-letter-spacing, -0.03em)",
    color: "var(--sat-editor-heading1, var(--sat-text-primary))",
  },
  "&.cm-focused": {
    outline: "none",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection":
    {
      backgroundColor:
        "var(--sat-editor-selection, color-mix(in srgb, var(--sat-accent-primary, #6366f1) 28%, transparent))",
    },
  "&:not(.cm-focused) > .cm-scroller > .cm-selectionLayer .cm-selectionBackground":
    {
      backgroundColor:
        "var(--sat-editor-selection-blur, color-mix(in srgb, var(--sat-surface-3, #334155) 50%, transparent))",
    },
  ".cm-cursor, .cm-dropCursor": {
    borderLeft: "2px solid var(--sat-editor-caret, var(--sat-text-primary))",
  },
  ".cm-matchingBracket": {
    backgroundColor:
      "color-mix(in srgb, var(--sat-accent-primary, #6366f1) 25%, transparent)",
    outline:
      "1px solid color-mix(in srgb, var(--sat-accent-primary, #6366f1) 50%, transparent)",
  },
  ".cm-nonmatchingBracket": {
    backgroundColor:
      "color-mix(in srgb, var(--sat-state-danger, #ef4444) 25%, transparent)",
    color: "var(--sat-state-danger, #ef4444)",
  },
  ".cm-specialChar": {
    color: "var(--sat-text-muted)",
  },
});

export const BASE_EDITOR_THEME = [
  baseTheme,
  syntaxHighlighting(defaultHighlightStyleOverride),
];
