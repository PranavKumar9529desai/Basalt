import { EditorView } from "@codemirror/view";

// ---------------------------------------------------------------------------
// Frontmatter Properties panel theme — `--sat-*` tokens only.
//
// Split out of frontmatter-block.ts, mirroring the per-widget theme modules
// (table-theme.ts, math-theme.ts, mermaid-theme.ts).
// ---------------------------------------------------------------------------

/** The interactive Properties panel; uses `--sat-*` tokens only. */
export const FRONTMATTER_WIDGET_THEME = EditorView.baseTheme({
  // Invariant: never use vertical margin on block widgets or line elements.
  // CM6 HeightMap measures getBoundingClientRect().height (border-box) and ignores
  // vertical margins, which causes coordinate desync in posAtCoords.
  ".cm-frontmatter-properties": {
    backgroundColor: "transparent",
    margin: "0",
    padding: "var(--sat-editor-property-title-gap, 8px) 0 1.5rem 0",
    borderBottom: "none",
    fontFamily: "inherit",
    fontSize: "inherit",
    lineHeight: "inherit",
  },
  ".cm-frontmatter-properties-header": {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "3px 6px",
    margin: "0 0 6px 0",
    borderRadius: "4px",
    cursor: "pointer",
    userSelect: "none",
    transition: "background-color 120ms ease",
  },
  ".cm-frontmatter-properties-header:hover": {
    backgroundColor: "var(--sat-surface-3)",
  },
  ".cm-fm-collapse-icon": {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "16px",
    height: "16px",
    color: "var(--sat-text-muted)",
    transition: "transform 150ms ease, color 120ms ease",
  },
  ".cm-frontmatter-properties.is-collapsed .cm-fm-collapse-icon": {
    transform: "rotate(-90deg)",
  },
  ".cm-frontmatter-properties.is-collapsed .cm-frontmatter-properties-rows, .cm-frontmatter-properties.is-collapsed .cm-fm-add":
    {
      display: "none",
    },
  ".cm-frontmatter-properties-title": {
    color: "var(--sat-text-muted)",
    fontFamily: "inherit",
    fontSize: "0.875em",
    fontWeight: "500",
    lineHeight: "1.2",
    transition: "color 120ms ease",
  },
  ".cm-frontmatter-properties-header:hover .cm-frontmatter-properties-title, .cm-frontmatter-properties-header:hover .cm-fm-collapse-icon":
    {
      color: "var(--sat-text-primary)",
    },
  ".cm-fm-row": {
    display: "flex",
    alignItems: "center",
    gap: "var(--sat-editor-property-gap, 8px)",
    margin: "0",
    padding: "3px 4px",
    minHeight: "28px",
    border: "1px solid transparent",
    borderRadius: "6px",
    transition: "background-color 120ms ease, border-color 120ms ease",
  },
  ".cm-fm-row:hover, .cm-fm-row:focus-within": {
    backgroundColor: "var(--sat-surface-3)",
  },
  ".cm-fm-row:focus-within": {
    boxShadow: "0 0 0 1px var(--sat-layout-divider, var(--sat-layout-border))",
  },
  ".cm-fm-row:hover .cm-fm-icon, .cm-fm-row:focus-within .cm-fm-icon": {
    color: "var(--sat-text-primary)",
  },
  ".cm-fm-icon": {
    flex: "0 0 16px",
    width: "16px",
    height: "16px",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    color: "var(--sat-text-muted)",
    opacity: "0.9",
  },
  ".cm-fm-icon svg": {
    width: "calc(var(--sat-editor-property-icon-size, 16px) - 2px)",
    height: "calc(var(--sat-editor-property-icon-size, 16px) - 2px)",
    display: "block",
  },
  ".cm-fm-key": {
    flex: "0 0 9em",
    width: "9em",
    minWidth: "0",
    background: "transparent",
    border: "none",
    color: "var(--sat-editor-property-key-color, var(--sat-text-muted))",
    fontFamily: "inherit",
    fontSize: "0.875em",
    lineHeight: "inherit",
    padding: "2px 4px",
    borderRadius: "2px",
  },
  ".cm-fm-key:focus": {
    background: "transparent",
    outline: "none",
    boxShadow: "none",
  },
  ".cm-fm-value": {
    flex: "1 1 auto",
    minWidth: "0",
    background: "transparent",
    border: "none",
    color: "var(--sat-editor-property-value-color, var(--sat-text-primary))",
    fontFamily: "inherit",
    fontSize: "0.875em",
    lineHeight: "inherit",
    padding: "2px 4px",
    borderRadius: "2px",
  },
  ".cm-fm-value:focus": {
    background: "transparent",
    outline: "none",
    boxShadow: "none",
  },
  ".cm-fm-value.cm-fm-empty::placeholder": {
    color: "var(--sat-editor-property-empty-color, var(--sat-text-muted))",
    opacity: "1",
  },
  ".cm-fm-list": {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "var(--sat-spacing-xs, 4px)",
    flex: "1 1 auto",
    position: "relative",
  },
  ".cm-fm-suggestions": {
    position: "absolute",
    zIndex: "5",
    left: "0",
    top: "calc(100% + 2px)",
    display: "flex",
    flexDirection: "column",
    minWidth: "160px",
    maxHeight: "300px",
    overflowY: "auto",
    padding: "4px",
    background: "var(--sat-editor-popover-bg, var(--sat-surface-2))",
    border:
      "1px solid var(--sat-editor-popover-border, var(--sat-layout-border))",
    borderRadius: "6px",
    boxShadow: "0 4px 12px rgba(0, 0, 0, 0.5)",
    fontFamily: "var(--sat-font-sans, system-ui, sans-serif)",
  },
  ".cm-fm-suggestions[hidden]": { display: "none" },
  ".cm-fm-suggestion": {
    textAlign: "left",
    background: "transparent",
    border: "none",
    color: "var(--sat-editor-popover-text, var(--sat-text-primary))",
    font: "inherit",
    fontSize: "var(--sat-type-title)",
    letterSpacing: "var(--sat-type-title-tracking)",
    fontWeight: "500",
    lineHeight: "1.4",
    padding: "6px 8px",
    borderRadius: "4px",
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  ".cm-fm-suggestion-match": {
    color: "var(--sat-editor-accent, #a78bfa)",
  },
  ".cm-fm-suggestion:hover, .cm-fm-suggestion:focus-visible": {
    background: "var(--sat-editor-popover-active-bg, var(--sat-surface-3))",
    color: "var(--sat-editor-popover-active-text, var(--sat-text-primary))",
    outline: "none",
  },
  ".cm-fm-chip": {
    display: "inline-flex",
    alignItems: "center",
    gap: "var(--sat-spacing-xs, 4px)",
    background: "color-mix(in srgb, var(--sat-text-primary) 8%, transparent)",
    border:
      "1px solid color-mix(in srgb, var(--sat-text-primary) 12%, transparent)",
    borderRadius: "var(--sat-radius-pill, 999px)",
    padding: "1px 8px",
    color: "var(--sat-text-primary)",
    fontSize: "inherit",
    lineHeight: "inherit",
  },
  ".cm-fm-chip-x": {
    background: "transparent",
    border: "none",
    color: "var(--sat-text-muted)",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "inherit",
    lineHeight: "inherit",
    padding: "0",
  },
  ".cm-fm-list-add": { flex: "0 0 90px", minWidth: "60px" },
  ".cm-fm-checkbox": { flex: "0 0 auto" },
  ".cm-fm-add .cm-fm-key, .cm-fm-add .cm-fm-value": { opacity: "0.7" },
  ".cm-fm-add-editor": {
    display: "flex",
    alignItems: "center",
    gap: "var(--sat-editor-property-gap, 8px)",
    flex: "1 1 auto",
  },
  ".cm-fm-add-editor[hidden]": { display: "none" },
  ".cm-fm-add-action": {
    display: "inline-flex",
    alignItems: "center",
    gap: "4px",
    background: "transparent",
    border: "none",
    color: "var(--sat-text-muted)",
    cursor: "pointer",
    fontFamily: "inherit",
    fontSize: "0.875em",
    lineHeight: "inherit",
    padding: "3px 8px",
    borderRadius: "4px",
    transition: "color 120ms ease, background-color 120ms ease",
  },
  ".cm-fm-add-action:hover": {
    color: "var(--sat-text-primary)",
    backgroundColor: "var(--sat-surface-3)",
  },
  ".cm-fm-error .cm-fm-value": {
    outline: "none",
    boxShadow: "0 1px 0 0 var(--sat-state-warning)",
  },
});
