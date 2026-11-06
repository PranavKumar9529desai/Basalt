import { EditorView } from "@codemirror/view";

/**
 * Theme for Mermaid diagram block widgets (ADR-032).
 *
 * Key decisions:
 * - Container uses --sat-surface-2 / --sat-layout-border for consistency with
 *   other block widgets (HTML, DQL, table).
 * - `.cm-mermaid-svg svg` forces max-width: 100% — fixing the #1 Obsidian
 *   Mermaid complaint (SVGs that overflow their containers and require manual
 *   CSS snippets to fix).
 * - Error state uses --sat-state-danger (same as DQL error styling).
 */
export const MERMAID_WIDGET_THEME = EditorView.baseTheme({
  // Invariant: no vertical margin on block widgets — use padding so CM6 HeightMap tracks geometry.
  ".cm-mermaid-container": {
    position: "relative",
    background: "var(--sat-surface-2, rgba(255,255,255,0.03))",
    border: "1px solid var(--sat-layout-border, rgba(255,255,255,0.08))",
    borderRadius: "8px",
    padding: "1rem",
    margin: "0",
    boxSizing: "border-box",
    overflow: "hidden",
  },
  ".cm-mermaid-svg": {
    display: "block",
    maxWidth: "100%",
    height: "auto",
    overflow: "hidden",
  },
  // The SVG element itself must also be constrained — Mermaid sometimes sets
  // an explicit width attribute on the <svg> that overrides CSS max-width
  // unless targeted specifically.
  ".cm-mermaid-svg svg": {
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
    fontSize: "0.875rem",
    color: "var(--sat-text-primary, #f1f5f9)",
  },
  ".mermaid-guard-description": {
    color: "var(--sat-text-muted, #94a3b8)",
    fontSize: "0.75rem",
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
    fontSize: "0.75rem",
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
