import { EditorView } from "@codemirror/view";

/**
 * Theme for Mermaid / Pele diagram block widgets (ADR-032).
 *
 * Key decisions:
 * - Container is transparent by default matching Obsidian, eliminating artificial
 *   card borders around diagrams.
 * - Maps --sat-* theme tokens directly to --pele-* variables for seamless dark/light
 *   theming and 1:1 Obsidian layout parity.
 * - `.cm-mermaid-svg svg` forces max-width: 100% and auto height.
 * - Error state uses --sat-state-danger.
 */
export const MERMAID_WIDGET_THEME = EditorView.baseTheme({
  // Invariant: no vertical margin on block widgets — use padding so CM6 HeightMap tracks geometry.
  ".cm-mermaid-container": {
    position: "relative",
    background: "transparent",
    border: "none",
    borderRadius: "var(--sat-radius-sm, 4px)",
    padding: "0.5rem 0",
    margin: "0",
    boxSizing: "border-box",
    overflow: "hidden",
    transition: "box-shadow 0.15s ease",
    "--pele-bg": "transparent",
    "--pele-fg": "var(--sat-text-primary, #e2e8f0)",
    "--pele-muted": "var(--sat-text-muted, #94a3b8)",
    "--pele-line": "var(--sat-text-primary, #e2e8f0)",
    "--pele-surface": "var(--sat-surface-2, rgba(255, 255, 255, 0.05))",
    "--pele-surface-alt": "var(--sat-surface-3, rgba(255, 255, 255, 0.08))",
    "--pele-border": "var(--sat-layout-border, rgba(255, 255, 255, 0.12))",
    "--pele-accent": "var(--sat-accent-fill, var(--sat-accent-primary, #3b82f6))",
    "--pele-critical": "var(--sat-state-danger, #ef4444)",
    "--pele-error": "var(--sat-state-danger, #ef4444)",
    "--pele-font": "var(--sat-font-sans, inherit)",
    "--pele-font-mono": "var(--sat-font-mono, monospace)",
    "--pele-radius": "4px",
    "--pele-title-weight": "600",
    "--pele-heading-weight": "600",
    "--pele-bold-weight": "700",
    "--pele-series-1": "var(--sat-accent-blue, #3b82f6)",
    "--pele-series-2": "var(--sat-accent-orange, #f59e0b)",
    "--pele-series-3": "var(--sat-accent-green, #10b981)",
    "--pele-series-4": "var(--sat-accent-red, #ef4444)",
    "--pele-series-5": "var(--sat-accent-cyan, #06b6d4)",
    "--pele-series-6": "var(--sat-accent-yellow, #eab308)",
    "--pele-series-7": "var(--sat-accent-purple, #a855f7)",
    "--pele-series-8": "var(--sat-accent-secondary, #ec4899)",
    "--pele-zoom-top": "6px",
    "--pele-zoom-right": "38px",
  },
  ".cm-mermaid-container:hover": {
    boxShadow: "0 0 0 1px var(--sat-layout-border)",
  },
  ".cm-mermaid-container .cm-code-btn-toggle": {
    opacity: "0",
    pointerEvents: "none",
    transition:
      "opacity 0.15s ease, background 0.15s ease, color 0.15s ease, transform 0.1s ease",
  },
  ".cm-mermaid-container:hover .cm-code-btn-toggle, .cm-mermaid-container:focus-within .cm-code-btn-toggle": {
    opacity: "0.85",
    pointerEvents: "auto",
  },
  ".cm-mermaid-container .cm-code-btn-toggle:hover, .cm-mermaid-container .cm-code-btn-toggle:focus-visible": {
    opacity: "1",
    pointerEvents: "auto",
    transform: "scale(1.05)",
    outline: "2px solid var(--sat-accent-fill)",
    outlineOffset: "1px",
  },
  ".cm-mermaid-svg": {
    position: "relative",
    display: "block",
    maxWidth: "100%",
    height: "auto",
    overflow: "hidden",
  },
  ".cm-mermaid-svg > div": {
    background: "var(--sat-surface-2) !important",
    border: "1px solid var(--sat-layout-border) !important",
    borderRadius: "var(--sat-radius-sm, 4px) !important",
    color: "var(--sat-text-primary) !important",
    boxShadow: "var(--sat-shadow-md)",
    zIndex: "10",
  },
  ".cm-mermaid-svg > div button": {
    color: "var(--sat-text-primary) !important",
  },
  ".cm-mermaid-svg > div button:hover": {
    background: "var(--sat-surface-3) !important",
  },
  // The SVG element itself must also be constrained — Mermaid sometimes sets
  // an explicit width attribute on the <svg> that overrides CSS max-width
  // unless targeted specifically.
  ".cm-mermaid-svg svg, .cm-mermaid-container svg.pele": {
    maxWidth: "100% !important",
    height: "auto !important",
    display: "block",
  },
  ".cm-mermaid-loading": {
    color: "var(--sat-text-muted, #64748b)",
    fontSize: "0.85em",
    padding: "0.5rem 0",
    fontStyle: "italic",
  },
  ".cm-mermaid-error": {
    color: "var(--sat-state-danger, #f87171)",
    fontSize: "0.85em",
    fontFamily: "var(--sat-font-mono)",
    whiteSpace: "pre-wrap",
    padding: "0.5rem 0",
  },
  ".cm-mermaid-container.is-guarded": {
    padding: "0",
    background: "var(--sat-surface-2, rgba(255, 255, 255, 0.03))",
    border: "1px solid var(--sat-layout-border, rgba(255, 255, 255, 0.08))",
    borderRadius: "8px",
  },
  ".mermaid-wrapper": {
    display: "flex",
    flexDirection: "column",
  },
  ".mermaid-guard-header": {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "0.75rem",
    padding: "0.625rem 1rem",
  },
  ".mermaid-guard-text": {
    display: "flex",
    flexDirection: "column",
    gap: "0.25rem",
    minWidth: "0",
  },
  ".mermaid-guard-title": {
    fontWeight: "600",
    fontSize: "0.875em",
    color: "var(--sat-text-primary, #f1f5f9)",
  },
  ".mermaid-guard-description": {
    color: "var(--sat-text-muted, #94a3b8)",
    fontSize: "0.75em",
  },
  ".mermaid-guard-actions": {
    display: "flex",
    alignItems: "center",
    gap: "0.5rem",
    flexShrink: "0",
  },
  ".mermaid-guard-btn": {
    background: "var(--sat-accent-primary, #6366f1)",
    color: "var(--sat-text-on-accent, #ffffff)",
    border: "none",
    borderRadius: "4px",
    padding: "0.35rem 0.75rem",
    fontSize: "0.75em",
    fontWeight: "500",
    cursor: "pointer",
    transition: "opacity 0.15s ease",
  },
  ".mermaid-guard-btn:hover": {
    opacity: "0.9",
  },
  ".mermaid-guard-source": {
    borderTop: "1px solid var(--sat-layout-border, rgba(255, 255, 255, 0.08))",
  },
  ".mermaid-guard-source pre": {
    margin: "0",
    padding: "0.75rem 1rem",
    border: "none",
    borderRadius: "0",
    backgroundColor: "var(--sat-surface-1, rgba(0, 0, 0, 0.2))",
    fontFamily: "var(--sat-font-mono, monospace)",
    fontSize: "0.85em",
    whiteSpace: "pre-wrap",
    overflowX: "auto",
    color: "var(--sat-text-secondary, #cbd5e1)",
  },
});
