import { EditorView } from "@codemirror/view";

/**
 * Find panel chrome. CM's stock panel is a light-gray flow element with browser
 * inputs; the app's editor is a themed surface, so the panel is restyled as a
 * floating card centered over the pane.
 *
 * Everything here is token-driven (ADR-001): the rules must not depend on CM's
 * `&light`/`&dark` defaults, because the app switches themes at runtime while
 * CM's theme class is static. Selectors that compete with CM defaults anchor
 * on the editor root (`&.cm-editor …`) so they outrank CM's `&light`/`&dark`
 * defaults without relying on stylesheet order.
 */
export const SEARCH_PANEL_THEME = EditorView.baseTheme({
  // Panel host: floating, centered, and transparent so opening find never
  // shifts the note (CM's default is an in-flow sticky strip).
  ".cm-panels": {
    position: "absolute",
    top: "0",
    left: "0",
    right: "0",
    display: "flex",
    justifyContent: "center",
    background: "transparent",
    border: "none",
    padding: "8px 10px 0",
    zIndex: "300",
    pointerEvents: "none",
  },
  ".cm-panels .cm-panel": {
    pointerEvents: "auto",
  },

  ".basalt-find": {
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
    width: "100%",
    maxWidth: "560px",
    fontFamily: "var(--sat-font-sans)",
    fontSize: "var(--sat-type-body, 13px)",
    lineHeight: "var(--sat-type-leading-normal, 1.5)",
    background: "var(--sat-surface-2)",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "var(--sat-radius-md, 8px)",
    boxShadow: "var(--sat-shadow-lg)",
    color: "var(--sat-text-primary)",
  },
  ".basalt-find-main, .basalt-find-replace": {
    display: "flex",
    alignItems: "center",
    gap: "2px",
    minHeight: "40px",
    padding: "0 6px",
    boxSizing: "border-box",
  },
  ".basalt-find-replace": {
    minHeight: "38px",
    borderTop: "1px solid var(--sat-layout-border)",
  },
  ".basalt-find-replace[hidden]": {
    display: "none",
  },

  ".basalt-find-icon": {
    display: "inline-flex",
    alignItems: "center",
    flex: "0 0 auto",
    padding: "0 4px",
    color: "var(--sat-text-muted)",
  },

  ".basalt-find-input": {
    flex: "1 1 auto",
    minWidth: "60px",
    border: "none",
    outline: "none",
    background: "transparent",
    color: "var(--sat-text-primary)",
    font: "inherit",
    padding: "4px 2px",
    caretColor: "var(--sat-accent-primary)",
  },
  ".basalt-find-input::placeholder": {
    color: "var(--sat-text-muted)",
  },
  ".basalt-find-input:focus": {
    outline: "none",
  },

  ".basalt-find-counter": {
    flex: "0 0 auto",
    minWidth: "3.5em",
    padding: "0 6px",
    color: "var(--sat-text-muted)",
    fontSize: "var(--sat-type-compact, 12px)",
    fontVariantNumeric: "tabular-nums",
    textAlign: "right",
    whiteSpace: "nowrap",
  },
  ".basalt-find-counter.is-empty": {
    color: "var(--sat-state-danger)",
  },

  ".basalt-find button": {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flex: "0 0 auto",
    height: "24px",
    minWidth: "24px",
    margin: "0",
    padding: "0 5px",
    border: "none",
    borderRadius: "var(--sat-radius-sm, 4px)",
    background: "transparent",
    color: "var(--sat-text-muted)",
    font: "inherit",
    fontSize: "var(--sat-type-compact, 12px)",
    cursor: "pointer",
  },
  ".basalt-find button:hover": {
    background: "var(--sat-surface-3)",
    color: "var(--sat-text-primary)",
  },
  ".basalt-find button:disabled": {
    background: "transparent",
    opacity: "0.4",
    cursor: "default",
  },
  ".basalt-find button[aria-pressed='true']": {
    background: "var(--sat-accent-primary-muted)",
    color: "var(--sat-text-primary)",
  },
  ".basalt-find button:focus-visible": {
    outline: "1px solid var(--sat-accent-primary)",
    outlineOffset: "-1px",
  },

  ".basalt-find-toggles": {
    display: "inline-flex",
    alignItems: "center",
    gap: "1px",
    padding: "0 2px",
  },
  ".basalt-find-expand svg": {
    transition: "transform 120ms ease-out",
  },
  ".basalt-find-expand[aria-expanded='true'] svg": {
    transform: "rotate(180deg)",
  },
  ".basalt-find-action": {
    padding: "0 8px",
  },
  ".basalt-find-action-primary": {
    color: "var(--sat-accent-primary)",
  },
  ".basalt-find-action-primary:hover": {
    color: "var(--sat-text-primary)",
  },

  // Match highlights: 2-class selectors beat CM's `&light .cm-searchMatch`
  // defaults regardless of the editor's static light/dark theme class.
  "&.cm-editor .cm-searchMatch": {
    backgroundColor: "var(--sat-find-match)",
    borderRadius: "2px",
  },
  "&.cm-editor .cm-searchMatch-selected": {
    backgroundColor: "var(--sat-find-match-active)",
    outline: "1px solid var(--sat-find-match-active-border)",
    borderRadius: "2px",
  },
});
