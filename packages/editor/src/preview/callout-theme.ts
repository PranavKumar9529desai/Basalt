import { EditorView } from "@codemirror/view";
import { CALLOUT_RING_CLASS, CALLOUT_SOURCE_CLASS } from "./callout-chrome";

/**
 * Callout presentation: every callout line carries the same card classes, so
 * the body stays editable markdown rendered by the normal pipeline (math,
 * tables, mermaid, embeds all work). The type class only supplies the
 * `--callout-*` custom properties; the card rules read them.
 */
export const CALLOUTS_THEME = EditorView.baseTheme({
  ".cm-line.cm-callout": {
    paddingLeft: "16px",
    paddingRight: "16px",
    borderLeft: "4px solid var(--callout-color, var(--sat-state-info))",
    backgroundColor: "var(--callout-bg, transparent)",
  },
  ".cm-callout-widget": {
    borderLeft: "4px solid var(--callout-color, var(--sat-state-info))",
    backgroundColor: "var(--callout-bg, transparent)",
    paddingLeft: "16px",
    paddingRight: "16px",
  },
  // Inside a callout the block widget is part of the card: suppress its
  // standalone hover box, but keep its own source chip — ownership is
  // nearest-first, so a nested math/table/diagram block still reveals just
  // its own source, while the callout chip reveals the whole callout.
  // `.cm-content` (not `.cm-editor`) is the ancestor to key on: style-mod
  // prefixes theme selectors with the editor's generated class on the SAME
  // element as `.cm-editor`, so `.ͼ1 .cm-editor …` never matches and the
  // nested math/table hover box leaked through.
  ".cm-content .cm-callout-widget:hover": {
    boxShadow: "none",
  },
  // One source control per rendered container: the outermost callout owns it,
  // so a nested math/table/diagram chip must not compete with the callout chip.
  ".cm-callout-widget .cm-code-btn-toggle": {
    display: "none",
  },
  [`.${CALLOUT_RING_CLASS}`]: {
    position: "absolute",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "var(--sat-radius-md, 6px)",
    pointerEvents: "none",
    zIndex: "20",
  },
  [`.${CALLOUT_RING_CLASS} .${CALLOUT_SOURCE_CLASS}`]: {
    pointerEvents: "auto",
  },
  ".cm-line.cm-callout-raw": {
    backgroundColor: "transparent",
  },
  ".cm-line.cm-callout-first": {
    paddingTop: "6px",
    borderTopLeftRadius: "var(--sat-radius-md, 6px)",
    borderTopRightRadius: "var(--sat-radius-md, 6px)",
  },
  ".cm-line.cm-callout-last": {
    paddingBottom: "6px",
    borderBottomLeftRadius: "var(--sat-radius-md, 6px)",
    borderBottomRightRadius: "var(--sat-radius-md, 6px)",
  },
  ".cm-callout-header": {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    fontWeight: "600",
    fontSize: "0.9em",
    color: "var(--callout-color, var(--sat-text-primary))",
    userSelect: "none",
    cursor: "text",
  },
  ".cm-callout-icon": {
    display: "inline-flex",
    alignItems: "center",
    color: "var(--callout-icon, var(--callout-color, var(--sat-text-primary)))",
  },
  ".cm-callout-header svg": {
    flexShrink: "0",
  },
  ".cm-callout-fold": {
    display: "inline-flex",
    alignItems: "center",
    marginLeft: "auto",
    opacity: "0.7",
    cursor: "pointer",
    fontSize: "0.85em",
    transition: "opacity 120ms ease",
  },
  ".cm-callout-fold:hover": {
    opacity: "1",
  },
  ".cm-callout-folded": {
    color: "var(--sat-text-muted)",
    fontStyle: "italic",
    paddingLeft: "16px",
  },
  ".cm-callout-note": {
    "--callout-color": "var(--sat-callout-note-border, var(--sat-state-info))",
    "--callout-icon": "var(--sat-callout-note-icon, var(--sat-callout-note-border))",
    "--callout-bg":
      "var(--sat-callout-note-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-callout-abstract": {
    "--callout-color":
      "var(--sat-callout-abstract-border, var(--sat-state-info))",
    "--callout-icon": "var(--sat-callout-abstract-icon, var(--sat-callout-abstract-border))",
    "--callout-bg":
      "var(--sat-callout-abstract-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-callout-info": {
    "--callout-color": "var(--sat-callout-info-border, var(--sat-state-info))",
    "--callout-icon": "var(--sat-callout-info-icon, var(--sat-callout-info-border))",
    "--callout-bg":
      "var(--sat-callout-info-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-callout-todo": {
    "--callout-color": "var(--sat-callout-todo-border, var(--sat-state-info))",
    "--callout-icon": "var(--sat-callout-todo-icon, var(--sat-callout-todo-border))",
    "--callout-bg":
      "var(--sat-callout-todo-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-callout-tip": {
    "--callout-color": "var(--sat-callout-tip-border, var(--sat-state-info))",
    "--callout-icon": "var(--sat-callout-tip-icon, var(--sat-callout-tip-border))",
    "--callout-bg":
      "var(--sat-callout-tip-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-callout-success": {
    "--callout-color":
      "var(--sat-callout-success-border, var(--sat-state-success))",
    "--callout-icon": "var(--sat-callout-success-icon, var(--sat-callout-success-border))",
    "--callout-bg":
      "var(--sat-callout-success-bg, color-mix(in srgb, var(--sat-state-success) 10%, transparent))",
  },
  ".cm-callout-question": {
    "--callout-color":
      "var(--sat-callout-question-border, var(--sat-state-warning))",
    "--callout-icon": "var(--sat-callout-question-icon, var(--sat-callout-question-border))",
    "--callout-bg":
      "var(--sat-callout-question-bg, color-mix(in srgb, var(--sat-state-warning) 10%, transparent))",
  },
  ".cm-callout-warning": {
    "--callout-color":
      "var(--sat-callout-warning-border, var(--sat-state-warning))",
    "--callout-icon": "var(--sat-callout-warning-icon, var(--sat-callout-warning-border))",
    "--callout-bg":
      "var(--sat-callout-warning-bg, color-mix(in srgb, var(--sat-state-warning) 10%, transparent))",
  },
  ".cm-callout-failure": {
    "--callout-color":
      "var(--sat-callout-failure-border, var(--sat-state-danger))",
    "--callout-icon": "var(--sat-callout-failure-icon, var(--sat-callout-failure-border))",
    "--callout-bg":
      "var(--sat-callout-failure-bg, color-mix(in srgb, var(--sat-state-danger) 10%, transparent))",
  },
  ".cm-callout-danger": {
    "--callout-color":
      "var(--sat-callout-danger-border, var(--sat-state-danger))",
    "--callout-icon": "var(--sat-callout-danger-icon, var(--sat-callout-danger-border))",
    "--callout-bg":
      "var(--sat-callout-danger-bg, color-mix(in srgb, var(--sat-state-danger) 10%, transparent))",
  },
  ".cm-callout-bug": {
    "--callout-color": "var(--sat-callout-bug-border, var(--sat-state-danger))",
    "--callout-icon": "var(--sat-callout-bug-icon, var(--sat-callout-bug-border))",
    "--callout-bg":
      "var(--sat-callout-bug-bg, color-mix(in srgb, var(--sat-state-danger) 10%, transparent))",
  },
  ".cm-callout-example": {
    "--callout-color":
      "var(--sat-callout-example-border, var(--sat-accent-strong, var(--sat-accent-primary)))",
    "--callout-icon": "var(--sat-callout-example-icon, var(--sat-callout-example-border))",
    "--callout-bg":
      "var(--sat-callout-example-bg, color-mix(in srgb, var(--sat-accent-strong, var(--sat-accent-primary)) 10%, transparent))",
  },
  ".cm-callout-quote": {
    "--callout-color":
      "var(--sat-callout-quote-border, var(--sat-text-muted))",
    "--callout-icon": "var(--sat-callout-quote-icon, var(--sat-callout-quote-border))",
    "--callout-bg":
      "var(--sat-callout-quote-bg, color-mix(in srgb, var(--sat-text-muted) 10%, transparent))",
  },
});
