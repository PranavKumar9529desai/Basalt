import { EditorView } from "@codemirror/view";

export const CALLOUT_WIDGET_THEME = EditorView.baseTheme({
  // Root of the block widget = the element CM6 measures. Its height must be
  // border-box only: a vertical margin here would be invisible to HeightMap and
  // shift every line below the callout in `posAtCoords`/`moveVertically`.
  // Vertical rhythm belongs here as padding (lint: no-vertical-margin-in-editor-theme).
  ".cm-callout-root": {
    padding: "1em 0",
  },
  // Two stacked callouts used to collapse their 1em margins; padding does not
  // collapse, so the follow-on root drops its top padding to keep one 1em gap.
  ".cm-callout-root + .cm-callout-root": {
    paddingTop: "0",
  },
  ".cm-callout": {
    margin: "0",
  },
  ".callout": {
    "--callout-color": "var(--sat-accent-primary)",
    overflow: "hidden",
    borderStyle: "solid",
    borderWidth: "0px",
    borderLeftWidth: "4px",
    borderLeftColor: "var(--callout-color)",
    borderRadius: "var(--sat-radius-md, 6px)",
    // Painted child of `.cm-callout-root`: the root's padding owns the gap.
    margin: "0",
    backgroundColor:
      "var(--callout-bg, color-mix(in oklch, var(--callout-color) 10%, transparent))",
    padding: "12px 16px",
    transition: "background-color 150ms ease",
    fontSize: "0.95em",
    lineHeight: "1.5",
  },
  ".callout[data-callout='note'], .callout[data-callout='info'], .callout[data-callout='todo']": {
    "--callout-color": "var(--sat-callout-note-border, var(--sat-state-info))",
  },
  ".callout[data-callout='tip'], .callout[data-callout='hint'], .callout[data-callout='important'], .callout[data-callout='abstract'], .callout[data-callout='summary'], .callout[data-callout='tldr']": {
    "--callout-color": "var(--sat-callout-tip-border, var(--sat-state-info))",
  },
  ".callout[data-callout='success'], .callout[data-callout='check'], .callout[data-callout='done']": {
    "--callout-color":
      "var(--sat-callout-success-border, var(--sat-state-success))",
  },
  ".callout[data-callout='question'], .callout[data-callout='help'], .callout[data-callout='faq']": {
    "--callout-color":
      "var(--sat-callout-question-border, var(--sat-state-warning))",
  },
  ".callout[data-callout='warning'], .callout[data-callout='caution'], .callout[data-callout='attention']": {
    "--callout-color":
      "var(--sat-callout-warning-border, var(--sat-state-warning))",
  },
  ".callout[data-callout='failure'], .callout[data-callout='fail'], .callout[data-callout='missing']": {
    "--callout-color":
      "var(--sat-callout-failure-border, var(--sat-state-danger))",
  },
  ".callout[data-callout='danger'], .callout[data-callout='error'], .callout[data-callout='bug']": {
    "--callout-color":
      "var(--sat-callout-danger-border, var(--sat-state-danger))",
  },
  ".callout[data-callout='example']": {
    "--callout-color":
      "var(--sat-callout-example-border, var(--sat-accent-strong, var(--sat-accent-primary)))",
  },
  ".callout[data-callout='quote'], .callout[data-callout='cite']": {
    "--callout-color":
      "var(--sat-callout-quote-border, var(--sat-text-muted))",
  },
  ".callout-title": {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "0.95em",
    fontWeight: "600",
    color: "var(--callout-color)",
    lineHeight: "1.3",
    paddingBottom: "8px",
    userSelect: "none",
    cursor: "default",
  },
  ".callout-icon": {
    flex: "0 0 auto",
    display: "flex",
    alignItems: "center",
    color: "var(--callout-color)",
  },
  ".callout-icon svg": {
    flexShrink: "0",
  },
  ".callout-title-inner": {
    fontWeight: "600",
    color: "var(--callout-color)",
  },
  ".callout-fold": {
    display: "flex",
    alignItems: "center",
    marginLeft: "auto",
    cursor: "pointer",
    opacity: "0.7",
    color: "var(--callout-color)",
    transition: "opacity 120ms ease, transform 120ms ease",
  },
  ".callout-fold:hover": {
    opacity: "1",
  },
  ".callout.is-collapsed .callout-content": {
    display: "none",
  },
  ".callout.is-collapsed .callout-fold svg": {
    transform: "rotate(-90deg)",
  },
  ".callout-content": {
    overflowX: "auto",
    color: "var(--sat-text-primary)",
  },
  ".callout-content h1, .callout-content h2, .callout-content h3, .callout-content h4, .callout-content h5, .callout-content h6": {
    margin: "0.6em 0 0.3em 0",
    fontWeight: "600",
    lineHeight: "1.3",
  },
  ".callout-content h1": {
    fontSize: "var(--sat-editor-h1-size)",
    color: "var(--sat-editor-heading1, var(--sat-text-primary))",
  },
  ".callout-content h2": {
    fontSize: "var(--sat-editor-h2-size)",
    color: "var(--sat-editor-heading2, var(--sat-text-primary))",
  },
  ".callout-content h3": {
    fontSize: "var(--sat-editor-h3-size)",
    color: "var(--sat-editor-heading3, var(--sat-text-primary))",
  },
  ".callout-content h4": {
    fontSize: "var(--sat-editor-h4-size)",
    color: "var(--sat-editor-heading4, var(--sat-text-primary))",
  },
  ".callout-content p": {
    margin: "0.4em 0",
    lineHeight: "1.5",
  },
  ".callout-content p:first-child": {
    marginTop: "0",
  },
  ".callout-content p:last-child": {
    marginBottom: "0",
  },
  ".callout-content .cm-math-block, .callout-content .math-block": {
    margin: "0.75em 0",
    textAlign: "center",
    overflowX: "auto",
    display: "block",
  },
  ".callout-content ul, .callout-content ol": {
    margin: "0.4em 0",
    paddingLeft: "1.5em",
  },
  ".callout-content li": {
    margin: "0.2em 0",
  },
  ".callout-content li.task-list-item": {
    listStyleType: "none",
    marginLeft: "-1.2em",
    display: "flex",
    alignItems: "baseline",
    gap: "6px",
  },
  ".callout-content pre": {
    padding: "8px 12px",
    backgroundColor: "var(--sat-surface-2, rgba(0, 0, 0, 0.2))",
    borderRadius: "var(--sat-radius-sm, 4px)",
    overflowX: "auto",
    margin: "0.5em 0",
  },
  ".callout-content code": {
    fontFamily: "var(--sat-font-mono, monospace)",
    fontSize: "0.9em",
  },
  ".callout-content p code, .callout-content li code": {
    padding: "0.15em 0.3em",
    backgroundColor: "var(--sat-surface-2, rgba(0, 0, 0, 0.2))",
    borderRadius: "var(--sat-radius-sm, 4px)",
  },
  ".callout-content .cm-wikilink": {
    color: "var(--sat-accent-primary)",
    textDecoration: "underline",
    textDecorationColor: "color-mix(in srgb, var(--sat-accent-fill) 50%, transparent)",
    cursor: "pointer",
  },
  // Folder links (`[[docs/]]`) — same glyph-first distinction as the editor.
  ".callout-content .cm-wikilink-folder": {
    color: "var(--sat-editor-folder-link, var(--sat-text-secondary))",
  },
  ".callout-content .cm-wikilink-folder::before": {
    content: '""',
    display: "inline-block",
    width: "0.8em",
    height: "0.8em",
    marginRight: "0.25em",
    verticalAlign: "-0.05em",
    backgroundColor: "currentColor",
    opacity: "0.8",
    maskImage:
      "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='black' d='M2 6.5A2.5 2.5 0 0 1 4.5 4h3.6c.5 0 1 .2 1.4.6L11 6h8.5A2.5 2.5 0 0 1 22 8.5v9A2.5 2.5 0 0 1 19.5 20h-15A2.5 2.5 0 0 1 2 17.5z'/></svg>\")",
    WebkitMaskImage:
      "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='black' d='M2 6.5A2.5 2.5 0 0 1 4.5 4h3.6c.5 0 1 .2 1.4.6L11 6h8.5A2.5 2.5 0 0 1 22 8.5v9A2.5 2.5 0 0 1 19.5 20h-15A2.5 2.5 0 0 1 2 17.5z'/></svg>\")",
    maskSize: "contain",
    WebkitMaskSize: "contain",
    maskRepeat: "no-repeat",
    WebkitMaskRepeat: "no-repeat",
  },
  ".callout-content .cm-link": {
    color: "var(--sat-accent-primary)",
    textDecoration: "underline",
  },
  ".callout-content blockquote": {
    margin: "0.5em 0",
    paddingLeft: "12px",
    borderLeft: "3px solid var(--sat-layout-border)",
    color: "var(--sat-text-muted)",
  },
});
