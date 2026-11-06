/**
 * Limit popover — preset chip grid, custom input, and reset button.
 * Chips are compact shadcn-ghost cells; the active preset gets the
 * accent border, matching the popover trigger's `--set` state.
 */

export const limitControls = {
  ".cm-task-toolbar-limit": {
    appearance: "none",
    WebkitAppearance: "none",
    backgroundColor: "var(--sat-surface-3, #1e293b)",
    color: "var(--sat-text-primary, #e2e8f0)",
    border: "1px solid var(--sat-layout-border, #334155)",
    borderRadius: "5px",
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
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
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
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
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
    borderRadius: "4px",
    color: "var(--sat-accent-primary, #3b82f6)",
    cursor: "pointer",
  },
};
