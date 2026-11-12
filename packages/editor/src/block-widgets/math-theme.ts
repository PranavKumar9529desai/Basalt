import { EditorView } from "@codemirror/view";

/**
 * Theme for Math (KaTeX) block and inline widgets (ADR-032).
 *
 * Uses Basalt's `--sat-*` design tokens:
 * - `.cm-math-block` centered display math with horizontal scroll if needed
 * - display blocks get the same hover box + reveal-chip treatment as diagram
 *   blocks (`mermaid-theme.ts`), so both source-carrying blocks read alike
 * - `.cm-math-inline` inline math styling matching surrounding text
 * - KaTeX color overrides via `--sat-text-primary` and `--sat-state-danger`
 */
export const MATH_WIDGET_THEME = EditorView.baseTheme({
  // Invariant: no vertical margin on block widgets — use padding so CM6 HeightMap tracks geometry.
  ".cm-math-block": {
    position: "relative",
    display: "block",
    textAlign: "center",
    padding: "1.25rem 0",
    margin: "0",
    overflowX: "auto",
    overflowY: "hidden",
    boxSizing: "border-box",
    borderRadius: "var(--sat-radius-sm, 4px)",
    transition: "box-shadow 0.15s ease",
  },
  ".cm-math-block:hover": {
    boxShadow: "0 0 0 1px var(--sat-layout-border)",
  },
  ".cm-math-block .cm-code-btn-toggle": {
    opacity: "0",
    pointerEvents: "none",
    transition:
      "opacity 0.15s ease, background 0.15s ease, color 0.15s ease, transform 0.1s ease",
  },
  ".cm-math-block:hover .cm-code-btn-toggle, .cm-math-block:focus-within .cm-code-btn-toggle": {
    opacity: "0.85",
    pointerEvents: "auto",
  },
  ".cm-math-block .cm-code-btn-toggle:hover, .cm-math-block .cm-code-btn-toggle:focus-visible": {
    opacity: "1",
    pointerEvents: "auto",
    transform: "scale(1.05)",
    outline: "2px solid var(--sat-accent-fill)",
    outlineOffset: "1px",
  },
  ".cm-math-inline": {
    display: "inline",
    verticalAlign: "baseline",
  },
  ".cm-math-loading": {
    color: "var(--sat-text-muted, #64748b)",
    fontSize: "0.85em",
    fontStyle: "italic",
    padding: "0 0.25rem",
  },
  ".cm-math-error": {
    color: "var(--sat-state-danger, #f87171)",
    fontSize: "0.85em",
    fontFamily: "var(--sat-font-mono)",
    cursor: "help",
  },
  // Ensure KaTeX typography uses theme variables
  ".katex": {
    fontSize: "1.05em",
    color: "var(--sat-text-primary)",
  },
  ".katex-display": {
    margin: "0 !important",
  },
});
