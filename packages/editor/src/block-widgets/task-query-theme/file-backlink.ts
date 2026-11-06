/**
 * File, backlink, group heading, and footer styles.
 */

export const fileBacklink = {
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
    fontSize: "var(--sat-type-compact)",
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
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
  },
};
