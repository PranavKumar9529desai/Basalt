/**
 * Core shell styles — outer container, loading/empty/error states,
 * toolbar shell, and task list.
 */

export const coreShell = {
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
    fontSize: "var(--sat-type-body)",
    letterSpacing: "var(--sat-type-body-tracking)",
    padding: "4px 0",
  },
  ".cm-task-error": {
    color: "var(--sat-state-danger, #f87171)",
    fontSize: "var(--sat-type-body)",
    letterSpacing: "var(--sat-type-body-tracking)",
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
};
