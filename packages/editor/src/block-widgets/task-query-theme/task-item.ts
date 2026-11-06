/**
 * Task item styles — checkbox, body, description, chips, priority/date/tag
 * colors, and urgency indicator.
 */

export const taskItem = {
  ".cm-task-item": {
    position: "relative",
    display: "flex",
    alignItems: "flex-start",
    gap: "8px",
    padding: "6px 0",
    fontSize: "var(--sat-type-body)",
    letterSpacing: "var(--sat-type-body-tracking)",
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
    fontSize: "var(--sat-type-label)",
    letterSpacing: "var(--sat-type-label-tracking)",
    lineHeight: "18px",
    whiteSpace: "nowrap",
    backgroundColor: "var(--sat-surface-3, #1e293b)",
    color: "var(--sat-text-secondary, #cbd5e1)",
  },
  ".cm-task-priority--highest": {
    color: "var(--sat-state-danger, #f87171)",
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
};
