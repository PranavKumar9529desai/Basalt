/**
 * Interactive toolbar chrome — summary text, controls container,
 * popover trigger/body, dropdown items, and separator.
 *
 * Rendered only in live preview; reading/search keep the toolbar empty
 * and the `:empty` rule in core-shell hides it.
 */

export const toolbarInteractive = {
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
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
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
    fontSize: "var(--sat-type-micro)",
    letterSpacing: "var(--sat-type-micro-tracking)",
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
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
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
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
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
};
