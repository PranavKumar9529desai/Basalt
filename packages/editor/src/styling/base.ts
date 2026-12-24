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
    fontFeatureSettings: '"cv02", "cv03", "cv04", "cv11"',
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
    // UI chrome, not prose: Obsidian renders gutter numbers in the smaller
    // interface font with tabular digits so the column does not jitter.
    fontFamily: "var(--sat-font-sans)",
    fontSize: "0.75em",
    fontVariantNumeric: "tabular-nums",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    padding: "0 12px 0 0",
    minWidth: "2.5ch",
  },
  // Inline fold chevron (Obsidian parity). Zero-width wrapper at the first
  // non-whitespace column; the glyph hangs into the left margin so enabling
  // folds never shifts the text.
  ".cm-fold-indicator": {
    display: "inline-block",
    position: "relative",
    width: "0",
    height: "1.4em",
    verticalAlign: "middle",
    cursor: "pointer",
    color: "var(--sat-text-muted)",
    opacity: "0",
    transition: "opacity 80ms ease-out",
  },
  ".cm-line:hover .cm-fold-indicator, .cm-fold-indicator.is-collapsed": {
    opacity: "1",
  },
  ".cm-fold-indicator .collapse-indicator": {
    position: "absolute",
    insetInlineEnd: "0",
    top: "0",
    height: "100%",
    display: "inline-flex",
    alignItems: "center",
    paddingInlineEnd: "5px",
    lineHeight: "1",
    transform: "rotate(0deg)",
    transition: "transform 100ms ease-in-out",
  },
  ".cm-fold-indicator .collapse-indicator svg": {
    display: "block",
    width: "10px",
    height: "10px",
    strokeWidth: "4px",
  },
  ".cm-fold-indicator.is-collapsed .collapse-indicator": {
    transform: "rotate(-90deg)",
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
  // Inline title + Obsidian sizer (ADR-016). `attachScrollHeader` builds
  // `.cm-sizer > [title, .cm-contentContainer > [.cm-gutters, .cm-content]]`.
  // Requires the `@codemirror/view` gutter-parent patch, because upstream
  // inserts gutters against `scrollDOM` and would throw after the reparent.
  "&[data-basalt-title] .cm-sizer": {
    display: "flex",
    flexDirection: "column",
    alignItems: "stretch",
    width: "100%",
    minHeight: "100%",
    maxWidth: "var(--sat-editor-readable-width, 700px)",
    marginInline: "auto",
    boxSizing: "border-box",
  },
  "&[data-basalt-title] .cm-contentContainer": {
    flex: "1 1 auto",
    display: "flex",
    alignItems: "stretch",
    width: "100%",
    overflowX: "visible",
  },
  "&[data-basalt-title] .cm-gutters": {
    flex: "0 0 auto",
    height: "auto",
    alignSelf: "stretch",
    marginInlineEnd: "var(--sat-editor-gutter-gap, 24px)",
  },
  "&[data-basalt-title] .cm-content": {
    width: "0",
    flex: "1 1 auto",
    maxWidth: "none",
    margin: "0",
  },
  // Obsidian aligns the metadata/properties block with the title, not with
  // the indented body lines: break it out over the gutter column.
  "&[data-basalt-title] .basalt-has-gutter .cm-frontmatter-properties": {
    marginInlineStart:
      "calc(-1 * (var(--sat-gutter-width, 32px) + var(--sat-editor-gutter-gap, 24px)))",
    width:
      "calc(100% + var(--sat-gutter-width, 32px) + var(--sat-editor-gutter-gap, 24px))",
    maxWidth: "none",
  },
  ".cm-scroller-title": {
    width: "100%",
    boxSizing: "border-box",
    marginBottom: "var(--sat-editor-property-title-gap, 0.5em)",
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
  ".cm-table-widget, .cm-table-block, .cm-math-block, .cm-mermaid-container, .cm-callout, .cm-block-shell, .cm-frontmatter-properties, .cm-code-block":
    {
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
        "var(--sat-editor-selection, color-mix(in oklch, var(--sat-accent-primary, #6366f1) 28%, transparent))",
    },
  "&:not(.cm-focused) > .cm-scroller > .cm-selectionLayer .cm-selectionBackground":
    {
      backgroundColor:
        "var(--sat-editor-selection-blur, color-mix(in oklch, var(--sat-surface-3, #334155) 50%, transparent))",
    },
  ".cm-cursor, .cm-dropCursor": {
    borderLeft:
      "2px solid var(--sat-editor-caret, var(--sat-accent-primary, #6366f1))",
    // A cursor landing inside a replaced block widget (frontmatter properties,
    // tables) inherits that widget's height and paints as a full-height bar
    // down its left edge. A caret is always one line tall — clamp it.
    maxHeight: "calc(var(--sat-editor-line-height, 1.6) * 1em)",
  },
  ".cm-matchingBracket": {
    backgroundColor:
      "color-mix(in oklch, var(--sat-surface-3, rgba(255, 255, 255, 0.15)) 20%, transparent)",
    borderRadius: "2px",
  },
  ".cm-nonmatchingBracket": {
    backgroundColor:
      "color-mix(in oklch, var(--sat-state-danger, #ef4444) 25%, transparent)",
    color: "var(--sat-state-danger, #ef4444)",
  },
  ".cm-specialChar": {
    color: "var(--sat-text-muted)",
  },
});

/**
 * Folded-section placeholder. CM ships `.cm-foldPlaceholder` with a light
 * `#eee` pill in `EditorView.baseTheme`; keep ours at normal theme precedence
 * (not `baseTheme`) so it wins regardless of extension order.
 */
const foldPlaceholderTheme = EditorView.theme({
  // Obsidian's folded-section placeholder is faint text, not a pill. Keep
  // this in the editor theme: CM injects its own `.cm-foldPlaceholder`
  // (#eee) after global CSS, so a plain stylesheet rule loses the cascade.
  ".cm-foldPlaceholder": {
    color: "var(--sat-text-muted)",
    backgroundColor: "transparent",
    border: "none",
    marginInlineStart: "8px",
    padding: "0",
    cursor: "pointer",
    userSelect: "none",
  },
  ".cm-foldPlaceholder:hover": {
    color: "var(--sat-text-primary)",
  },
});

export const BASE_EDITOR_THEME = [
  baseTheme,
  foldPlaceholderTheme,
  syntaxHighlighting(defaultHighlightStyleOverride),
];
