import { EditorView } from "@codemirror/view";
import { TASK_CHECKBOX_STYLE } from "../styling/task-checkbox";

export const TASK_WIDGET_THEME = EditorView.baseTheme({
  ".cm-task-result": {
    position: "relative",
    padding: "10px 14px",
    borderRadius: "6px",
    border: "1px solid var(--sat-layout-border, #334155)",
    backgroundColor: "var(--sat-surface-2, #0f172a)",
    marginBottom: "4px",
  },
  ".cm-task-loading, .cm-task-empty": {
    color: "var(--sat-text-muted, #94a3b8)",
    fontSize: "13px",
    padding: "4px 0",
  },
  ".cm-task-error": {
    color: "var(--sat-state-error, #f87171)",
    fontSize: "13px",
    padding: "4px 0",
  },
  // Toolbar shell — hidden when empty so reading/search-preview render no
  // chrome; live preview fills it with the native controls.
  ".cm-task-toolbar": {
    display: "flex",
    alignItems: "center",
    marginBottom: "6px",
    paddingBottom: "4px",
    borderBottom: "1px solid var(--sat-layout-border, #334155)",
    minHeight: "24px",
  },
  ".cm-task-toolbar:empty": {
    display: "none",
  },
  ".cm-task-list": {
    listStyle: "none",
    margin: "0",
    padding: "0",
  },
  ".cm-task-table-header, .cm-task-table-row": {
    display: "grid",
    gridTemplateColumns: "minmax(82px, 0.8fr) minmax(0, 2.5fr) minmax(58px, 0.6fr) minmax(86px, 0.9fr) minmax(64px, 0.8fr) minmax(0, 1fr)",
    alignItems: "center",
    columnGap: "10px",
  },
  ".cm-task-table-header": {
    padding: "5px 0",
    borderBottom: "1px solid var(--sat-layout-border, #334155)",
    color: "var(--sat-text-muted, #94a3b8)",
    fontSize: "10px",
    fontWeight: "600",
    letterSpacing: "0.05em",
    textTransform: "uppercase",
  },
  ".cm-task-table": {
    listStyle: "none",
    margin: "0",
    padding: "0",
  },
  ".cm-task-table-row": {
    minHeight: "38px",
    padding: "6px 0",
    borderBottom: "1px solid color-mix(in srgb, var(--sat-layout-border, #334155) 55%, transparent)",
    fontSize: "12px",
  },
  ".cm-task-table-row:hover": {
    backgroundColor: "color-mix(in srgb, var(--sat-surface-3, #1e293b) 55%, transparent)",
  },
  ".cm-task-table-status": {
    display: "inline-flex",
    alignItems: "center",
    gap: "5px",
    minWidth: "0",
  },
  ".cm-task-status-label": {
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--sat-text-secondary, #cbd5e1)",
    fontSize: "11px",
  },
  ".cm-task-table-task": {
    minWidth: "0",
    color: "var(--sat-text-primary, #e2e8f0)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  ".cm-task-table-secondary": {
    display: "inline-block",
    marginLeft: "8px",
    color: "var(--sat-text-muted, #94a3b8)",
    fontSize: "10px",
  },
  ".cm-task-table-tags": {
    display: "flex",
    gap: "3px",
    minWidth: "0",
    overflow: "hidden",
  },
  ".cm-task-table-source": {
    display: "flex",
    alignItems: "center",
    gap: "3px",
    minWidth: "0",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  ".cm-task-table-source .cm-task-backlink": {
    minWidth: "0",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  ".cm-task-table-line, .cm-task-table-muted": {
    color: "var(--sat-text-muted, #94a3b8)",
  },
  ".cm-task-item": {
    position: "relative",
    display: "flex",
    alignItems: "flex-start",
    gap: "8px",
    padding: "6px 0",
    fontSize: "13px",
  },
  // (see src/styling/task-checkbox.ts). Static by default; live-preview rows
  // render it as a focusable button — opts into the pointer cursor + button
  // reset.
  ".cm-task-item .cm-task-checkbox": {
    marginTop: "3px",
    cursor: "default",
  },
  "button.cm-task-checkbox": {
    appearance: "none",
    WebkitAppearance: "none",
    padding: "0",
    margin: "0",
    font: "inherit",
    color: "inherit",
    cursor: "pointer",
  },
  // Row awaiting its toggle IPC response — muted + inert against double-taps
  // until the vault-event refresh (or the IPC resolution) lands.
  ".cm-task-checkbox--pending": {
    opacity: "0.45",
    pointerEvents: "none",
  },
  ...TASK_CHECKBOX_STYLE,
  ".cm-task-body": {
    flex: "1 1 auto",
    minWidth: "0",
  },
  ".cm-task-desc": {
    color: "var(--sat-text-primary, #e2e8f0)",
  },
  ".cm-task-chips": {
    display: "inline-flex",
    flexWrap: "wrap",
    gap: "4px",
    marginLeft: "8px",
  },
  ".cm-task-chip": {
    borderRadius: "4px",
    padding: "0 6px",
    fontSize: "11px",
    lineHeight: "18px",
    whiteSpace: "nowrap",
    backgroundColor: "var(--sat-surface-3, #1e293b)",
    color: "var(--sat-text-secondary, #cbd5e1)",
  },
  ".cm-task-priority--highest": {
    color: "var(--sat-state-error, #f87171)",
  },
  ".cm-task-priority--high": {
    color: "#fb923c",
  },
  ".cm-task-priority--medium": {
    color: "var(--sat-accent-primary, #3b82f6)",
  },
  ".cm-task-priority--low": {
    color: "#a3e635",
  },
  ".cm-task-priority--lowest": {
    color: "var(--sat-text-muted, #94a3b8)",
  },
  ".cm-task-date--due": {
    color: "#facc15",
  },
  ".cm-task-date--scheduled": {
    color: "var(--sat-accent-secondary, #8b5cf6)",
  },
  ".cm-task-tag": {
    color: "var(--sat-accent-primary, #3b82f6)",
  },
  ".cm-task-urgency": {
    color: "var(--sat-text-muted, #94a3b8)",
  },
  ".cm-task-file": {
    flexShrink: "0",
    maxWidth: "180px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  ".cm-task-backlink": {
    color: "var(--sat-text-muted, #94a3b8)",
    textDecoration: "none",
    cursor: "pointer",
  },
  ".cm-task-backlink:hover": {
    textDecoration: "underline",
    color: "var(--sat-text-secondary, #cbd5e1)",
  },
  ".cm-task-group-title": {
    margin: "6px 0 2px",
    fontSize: "12px",
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: "var(--sat-text-secondary, #cbd5e1)",
  },
  ".cm-task-group-count": {
    color: "var(--sat-text-muted, #94a3b8)",
    fontWeight: "400",
  },
  ".cm-task-footer": {
    marginTop: "6px",
    paddingTop: "4px",
    borderTop: "1px solid var(--sat-layout-border, #334155)",
    color: "var(--sat-text-muted, #94a3b8)",
    fontSize: "11px",
  },
  // ── interactive chrome (live preview; rendered only when interactive) ──
  // Toolbar shell doubles as the legacy shadcn mount anchor — when we render
  // native controls it is never empty, but reading/search keep it empty and
  // the `:empty` rule above hides it, so static surfaces stay clean.
  ".cm-task-toolbar-summary": {
    flex: "1 1 auto",
    minWidth: "0",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    color: "var(--sat-text-muted, #94a3b8)",
  },
  ".cm-task-toolbar-controls": {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    flexShrink: "0",
  },
  // Popover trigger — shadcn ghost/sm button look: quiet border, muted
  // text; the chevron rotates on open; `--set` controls (a sort/group/limit
  // is active) get the accent color like a filled shadcn trigger.
  ".cm-task-toolbar-popover": {
    position: "relative",
  },
  ".cm-task-toolbar-popover > summary": {
    appearance: "none",
    WebkitAppearance: "none",
    listStyle: "none",
    display: "inline-flex",
    alignItems: "center",
    gap: "3px",
    cursor: "pointer",
    fontSize: "11px",
    lineHeight: "16px",
    color: "var(--sat-text-secondary, #cbd5e1)",
    border: "1px solid var(--sat-layout-border, #334155)",
    backgroundColor: "var(--sat-surface-3, #1e293b)",
    borderRadius: "4px",
    padding: "1px 7px",
    whiteSpace: "nowrap",
    userSelect: "none",
  },
  ".cm-task-toolbar-popover > summary::-webkit-details-marker": {
    display: "none",
  },
  ".cm-task-toolbar-popover > summary::after": {
    content: "'▾'",
    fontSize: "9px",
    opacity: "0.7",
    transition: "transform 120ms ease",
  },
  ".cm-task-toolbar-popover[open] > summary::after": {
    transform: "rotate(180deg)",
  },
  ".cm-task-toolbar-popover > summary:hover": {
    color: "var(--sat-text-primary, #e2e8f0)",
    borderColor: "var(--sat-layout-border-light, #475569)",
  },
  ".cm-task-toolbar-popover--set > summary": {
    color: "var(--sat-accent-primary, #3b82f6)",
    borderColor: "var(--sat-accent-primary, #3b82f6)",
  },
  ".cm-task-toolbar-popover[open] > summary": {
    color: "var(--sat-text-primary, #e2e8f0)",
  },
  ".cm-task-toolbar-popover-body": {
    position: "absolute",
    right: "0",
    top: "calc(100% + 4px)",
    zIndex: "100",
    minWidth: "170px",
    backgroundColor: "var(--sat-surface-2, #0f172a)",
    border: "1px solid var(--sat-layout-border, #334155)",
    borderRadius: "8px",
    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.35)",
    padding: "4px",
    display: "grid",
    gap: "1px",
  },
  // Popover rows — shadcn dropdown-item semantics: padded row, hover fill,
  // leading check cell for the active/checked state.
  ".cm-task-toolbar-item": {
    appearance: "none",
    WebkitAppearance: "none",
    background: "none",
    border: "none",
    width: "100%",
    display: "flex",
    alignItems: "center",
    gap: "6px",
    textAlign: "left",
    padding: "4px 8px",
    borderRadius: "5px",
    fontSize: "12px",
    lineHeight: "18px",
    color: "var(--sat-text-secondary, #cbd5e1)",
    cursor: "pointer",
    font: "inherit",
  },
  ".cm-task-toolbar-item:hover": {
    backgroundColor: "var(--sat-surface-3, #1e293b)",
    color: "var(--sat-text-primary, #e2e8f0)",
  },
  ".cm-task-toolbar-item-check": {
    width: "14px",
    flexShrink: "0",
    textAlign: "center",
    fontSize: "11px",
    lineHeight: "18px",
    color: "var(--sat-accent-primary, #3b82f6)",
  },
  ".cm-task-toolbar-item--checked": {
    color: "var(--sat-accent-primary, #3b82f6)",
  },
  ".cm-task-toolbar-item--reverse": {
    color: "var(--sat-text-muted, #94a3b8)",
  },
  ".cm-task-toolbar-sep": {
    height: "1px",
    margin: "2px 0",
    backgroundColor: "var(--sat-layout-border, #334155)",
  },
  // Limit popover — preset chip grid + full-width custom input. Chips are
  // compact shadcn-ghost cells; the active preset gets the accent border,
  // matching the popover trigger's `--set` state.
  ".cm-task-toolbar-limit": {
    appearance: "none",
    WebkitAppearance: "none",
    backgroundColor: "var(--sat-surface-3, #1e293b)",
    color: "var(--sat-text-primary, #e2e8f0)",
    border: "1px solid var(--sat-layout-border, #334155)",
    borderRadius: "5px",
    fontSize: "12px",
    width: "56px",
    padding: "3px 6px",
    marginBottom: "2px",
  },

  ".cm-task-limit-grid": {
    display: "grid",
    gridTemplateColumns: "repeat(3, 1fr)",
    gap: "4px",
    padding: "4px 4px 2px",
  },
  ".cm-task-limit-chip": {
    appearance: "none",
    WebkitAppearance: "none",
    background: "none",
    border: "1px solid var(--sat-layout-border, #334155)",
    borderRadius: "5px",
    padding: "3px 0",
    fontSize: "11px",
    lineHeight: "16px",
    color: "var(--sat-text-secondary, #cbd5e1)",
    cursor: "pointer",
    font: "inherit",
  },
  ".cm-task-limit-chip:hover": {
    backgroundColor: "var(--sat-surface-3, #1e293b)",
    color: "var(--sat-text-primary, #e2e8f0)",
    borderColor: "var(--sat-layout-border-light, #475569)",
  },
  ".cm-task-limit-chip--checked": {
    color: "var(--sat-accent-primary, #3b82f6)",
    borderColor: "var(--sat-accent-primary, #3b82f6)",
  },
  ".cm-task-limit-custom": {
    padding: "4px",
  },
  ".cm-task-limit-custom .cm-task-toolbar-limit": {
    width: "100%",
    boxSizing: "border-box",
    margin: "0",
  },
  ".cm-task-toolbar-limit:focus": {
    outline: "none",
    borderColor: "var(--sat-accent-primary, #3b82f6)",
  },
  ".cm-task-toolbar-reset": {
    appearance: "none",
    WebkitAppearance: "none",
    background: "none",
    border: "none",
    padding: "3px 4px",
    marginTop: "3px",
    textAlign: "left",
    fontSize: "12px",
    borderRadius: "4px",
    color: "var(--sat-accent-primary, #3b82f6)",
    cursor: "pointer",
  },
  ".cm-task-explain": {
    minWidth: "220px",
  },
  ".cm-task-explain-section": {
    display: "grid",
    gap: "1px",
    padding: "2px 4px",
  },
  ".cm-task-explain-title": {
    fontSize: "10px",
    fontWeight: "600",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    color: "var(--sat-text-muted, #94a3b8)",
  },
  ".cm-task-explain-section--danger .cm-task-explain-title": {
    color: "var(--sat-state-warning, #fbbf24)",
  },
  ".cm-task-explain-section ul": {
    listStyle: "none",
    margin: "0",
    padding: "0",
  },
  ".cm-task-explain-section li": {
    fontSize: "11px",
    color: "var(--sat-text-secondary, #cbd5e1)",
  },
  // Per-row action menu — native <details> positioned absolutely so it never
  // contributes to the flex-row height (the alignment regression: Chrome's
  // default summary padding expands the details box in a flex context).
  ".cm-task-row-menu": {
    position: "absolute",
    right: "0",
    top: "3px",
    zIndex: "10",
    flexShrink: "0",
  },
  ".cm-task-row-menu > summary": {
    appearance: "none",
    WebkitAppearance: "none",
    listStyle: "none",
    cursor: "pointer",
    background: "none",
    border: "none",
    padding: "0 2px",
    margin: "0",
    fontSize: "12px",
    lineHeight: "1",
    color: "var(--sat-text-muted, #94a3b8)",
    borderRadius: "4px",
  },
  ".cm-task-row-menu > summary::-webkit-details-marker": {
    display: "none",
  },
  ".cm-task-row-menu > summary:hover": {
    color: "var(--sat-text-primary, #e2e8f0)",
    backgroundColor: "var(--sat-surface-3, #1e293b)",
  },
  ".cm-task-row-menu-body": {
    position: "absolute",
    right: "0",
    top: "calc(100% + 2px)",
    zIndex: "10",
    minWidth: "140px",
    backgroundColor: "var(--sat-surface-2, #0f172a)",
    border: "1px solid var(--sat-layout-border, #334155)",
    borderRadius: "6px",
    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.35)",
    padding: "2px",
    display: "grid",
    gap: "1px",
  },
  ".cm-task-row-menu-item": {
    appearance: "none",
    WebkitAppearance: "none",
    background: "none",
    border: "none",
    width: "100%",
    textAlign: "left",
    padding: "4px 8px",
    borderRadius: "4px",
    fontSize: "12px",
    color: "var(--sat-text-secondary, #cbd5e1)",
    cursor: "pointer",
  },
  ".cm-task-row-menu-item:hover": {
    backgroundColor: "var(--sat-surface-3, #1e293b)",
    color: "var(--sat-text-primary, #e2e8f0)",
  },
});
