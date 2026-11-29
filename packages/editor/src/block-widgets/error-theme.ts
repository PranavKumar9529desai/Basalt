import { EditorView } from "@codemirror/view";

/** Styling for the fallback a widget controller mounts when a spec fails.
 *  The theme owns this box so it cannot inherit code-block typography, and the
 *  measured root carries padding rather than a vertical margin. */
export const WIDGET_ERROR_THEME = EditorView.baseTheme({
  ".cm-block-widget-error": {
    margin: 0,
    padding: "0.75rem 1rem",
    borderRadius: "6px",
    backgroundColor: "var(--sat-editor-inline-bg, #0b1220)",
    color: "var(--sat-text-muted, #94a3b8)",
    fontFamily: "var(--sat-font-mono, ui-monospace, monospace)",
    whiteSpace: "pre-wrap",
    overflowX: "auto",
    boxSizing: "border-box",
  },
});
