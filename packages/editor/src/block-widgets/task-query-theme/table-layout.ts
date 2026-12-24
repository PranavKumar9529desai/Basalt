/**
 * Table layout styles — grid columns, header, rows, status/task/tags/source
 * columns, and muted/line helpers.
 */

export const tableLayout = {
  ".cm-task-table-header, .cm-task-table-row": {
    display: "grid",
    gridTemplateColumns:
      "minmax(82px, 0.8fr) minmax(0, 2.5fr) minmax(58px, 0.6fr) minmax(86px, 0.9fr) minmax(64px, 0.8fr) minmax(0, 1fr)",
    alignItems: "center",
    columnGap: "10px",
  },
  ".cm-task-table-header": {
    padding: "5px 0",
    borderBottom: "1px solid var(--sat-layout-border, #334155)",
    color: "var(--sat-text-muted, #94a3b8)",
    fontSize: "var(--sat-type-micro)",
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
    borderBottom:
      "1px solid color-mix(in oklch, var(--sat-layout-border, #334155) 55%, transparent)",
    fontSize: "var(--sat-type-compact)",
    letterSpacing: "var(--sat-type-compact-tracking)",
  },
  ".cm-task-table-row:hover": {
    backgroundColor:
      "color-mix(in oklch, var(--sat-surface-3, #1e293b) 55%, transparent)",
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
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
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
    fontSize: "var(--sat-type-micro)",
    letterSpacing: "var(--sat-type-micro-tracking)",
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
};
