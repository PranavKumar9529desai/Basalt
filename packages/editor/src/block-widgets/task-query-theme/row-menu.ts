/**
 * Per-row action menu — native <details> positioned absolutely so it never
 * contributes to the flex-row height (the alignment regression: Chrome's
 * default summary padding expands the details box in a flex context).
 */

export const rowMenu = {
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
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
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
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
    color: "var(--sat-text-secondary, #cbd5e1)",
    cursor: "pointer",
  },
  ".cm-task-row-menu-item:hover": {
    backgroundColor: "var(--sat-surface-3, #1e293b)",
    color: "var(--sat-text-primary, #e2e8f0)",
  },
};
