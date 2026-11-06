/**
 * Explain panel — section grid, title, list, and danger variant.
 */

export const explainSection = {
  ".cm-task-explain": {
    minWidth: "220px",
  },
  ".cm-task-explain-section": {
    display: "grid",
    gap: "1px",
    padding: "2px 4px",
  },
  ".cm-task-explain-title": {
    fontSize: "var(--sat-type-micro)",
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
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
    color: "var(--sat-text-secondary, #cbd5e1)",
  },
};
