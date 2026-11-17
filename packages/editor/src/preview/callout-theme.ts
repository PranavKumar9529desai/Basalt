import { EditorView } from "@codemirror/view";
import {
  CALLOUT_CHIP_ACTIVE_CLASS,
  CALLOUT_RING_CLASS,
  CALLOUT_SOURCE_CLASS,
} from "./callout-chrome";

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
    // A row inside a child callout shows the parent's card; the child's own
    // colours live on its inset pseudo element.
    borderLeft:
      "4px solid var(--callout-under-color, var(--callout-color, var(--sat-state-info)))",
    backgroundColor: "var(--callout-under-bg, var(--callout-bg, transparent))",
  },
  // Fenced code keeps its own card inside a callout — nested, inset by the
  // container's 16px so it never touches the callout border (Obsidian's
  // nesting). The card is a pseudo-element per line, stacked behind the text
  // by the line's own stacking context; only the fence's ends get corners and
  // vertical padding, so the block reads as one inset card.
  ".cm-line.cm-callout.cm-live-code": {
    position: "relative",
    zIndex: "0",
    // 16px container inset + the shared code-card padding on each side.
    paddingLeft:
      "calc(16px + var(--sat-editor-code-padding-inline, 16px))",
    paddingRight:
      "calc(16px + var(--sat-editor-code-padding-inline, 16px))",
  },
  ".cm-line.cm-callout.cm-live-code::before": {
    content: '""',
    position: "absolute",
    top: "0",
    bottom: "0",
    left: "16px",
    right: "16px",
    zIndex: "-1",
    backgroundColor:
      "var(--code-background, var(--sat-editor-code-bg, var(--sat-surface-2)))",
    border:
      "var(--code-border-width, var(--sat-editor-code-border-width, 0px)) solid var(--code-border-color, var(--sat-editor-code-border-color, transparent))",
  },
  ".cm-line.cm-callout.cm-live-code-begin": {
    paddingTop: "8px",
  },
  ".cm-line.cm-callout.cm-live-code-begin::before": {
    top: "6px",
    borderTopLeftRadius:
      "var(--code-radius, var(--sat-editor-code-radius, var(--sat-radius-sm, 4px)))",
    borderTopRightRadius:
      "var(--code-radius, var(--sat-editor-code-radius, var(--sat-radius-sm, 4px)))",
  },
  ".cm-line.cm-callout.cm-live-code-end": {
    paddingBottom: "8px",
  },
  ".cm-line.cm-callout.cm-live-code-end::before": {
    bottom: "6px",
    borderBottomLeftRadius:
      "var(--code-radius, var(--sat-editor-code-radius, var(--sat-radius-sm, 4px)))",
    borderBottomRightRadius:
      "var(--code-radius, var(--sat-editor-code-radius, var(--sat-radius-sm, 4px)))",
  },
  ".cm-line.cm-callout.cm-live-code-begin.cm-live-code-end::before": {
    borderRadius:
      "var(--code-radius, var(--sat-editor-code-radius, var(--sat-radius-sm, 4px)))",
  },
  // The copy flair floats on the fence line; keep it inside the card.
  ".cm-line.cm-callout .cm-code-flair": {
    top: "12px",
    right: "24px",
  },
  // The kernel wraps a widget claimed by a callout in `.cm-block-shell`; the
  // shell — not the widget root — owns the card background, border, and inset,
  // so the widget keeps its own layout (the table's add-strip gutters no
  // longer cancel the callout inset).
  ".cm-block-shell": {
    display: "block",
    boxSizing: "border-box",
  },
  ".cm-block-shell.cm-callout-shell": {
    borderLeft:
      "4px solid var(--callout-under-color, var(--callout-color, var(--sat-state-info)))",
    backgroundColor: "var(--callout-under-bg, var(--callout-bg, transparent))",
    paddingLeft: "16px",
    paddingRight: "16px",
  },
  // Inside a container the hover ring is the container's: suppress the nested
  // widget's standalone hover box. The element chain is the higher-specificity
  // part — the widget themes declare `.<root>:hover` themselves. `.cm-content`
  // (not `.cm-editor`) is the ancestor to key on: style-mod prefixes theme
  // selectors with the editor's generated class on the SAME element as
  // `.cm-editor`, so `.ͼ1 .cm-editor …` never matches.
  ".cm-content .cm-block-shell > *:hover": {
    boxShadow: "none",
  },
  // One painter per row: a construct that draws its own card (HTML block,
  // fenced code, nested quote accent) drops that box inside a callout, so the
  // container's edge stays continuous instead of ending above the construct.
  ".cm-block-shell.cm-callout-shell .cm-live-html-block": {
    background: "transparent",
    borderWidth: "0",
    borderRadius: "0",
    padding: "0.75rem 0",
  },
  // A widget that closes the callout carries the card's bottom edge: the
  // kernel shell replaces the lines, so `cm-callout-last` never lands on them.
  ".cm-block-shell.cm-callout-shell-last": {
    paddingBottom: "6px",
    borderBottomLeftRadius: "var(--sat-radius-md, 6px)",
    borderBottomRightRadius: "var(--sat-radius-md, 6px)",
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
  // One chip per edit unit: while the callout chip is up (state class set by
  // the chrome plugin), the widget chips inside must not compete with it, or a
  // focused widget lights a second one.
  [`.cm-content.${CALLOUT_CHIP_ACTIVE_CLASS} .cm-block-shell .cm-widget-source`]:
    {
      opacity: "0",
      pointerEvents: "none",
    },
  // A nested callout is an inset card inside the parent's continuous card:
  // the row keeps the parent background and the child paints itself 16px in,
  // so the two cards never share one line's colour.
  ".cm-line.cm-callout-nested-card, .cm-block-shell.cm-callout-nested-card": {
    position: "relative",
    zIndex: "0",
    paddingLeft: "36px",
    paddingRight: "36px",
  },
  ".cm-callout-nested-card::before": {
    content: '""',
    position: "absolute",
    top: "0",
    bottom: "0",
    left: "16px",
    right: "16px",
    zIndex: "-1",
    backgroundColor: "var(--callout-bg, transparent)",
    borderLeft: "3px solid var(--callout-color, var(--sat-state-info))",
  },
  ".cm-callout-nested-card.cm-callout-nested-first": {
    paddingTop: "6px",
  },
  ".cm-callout-nested-card.cm-callout-nested-first::before": {
    top: "6px",
    borderTopLeftRadius: "var(--sat-radius-md, 6px)",
    borderTopRightRadius: "var(--sat-radius-md, 6px)",
  },
  ".cm-callout-nested-card.cm-callout-nested-last": {
    paddingBottom: "6px",
  },
  ".cm-callout-nested-card.cm-callout-nested-last::before": {
    bottom: "6px",
    borderBottomLeftRadius: "var(--sat-radius-md, 6px)",
    borderBottomRightRadius: "var(--sat-radius-md, 6px)",
  },
  ".cm-callout-nested-card.cm-callout-nested-first.cm-callout-nested-last::before": {
    borderRadius: "var(--sat-radius-md, 6px)",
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
  // Caps belong to the container's rendered edge. A line followed by a widget
  // shell or a nested callout is not the card's end: rounding it there draws a
  // false edge across the card (the "divided into parts" look).
  // Rows are measured at fractional heights, so per-row backgrounds can leave
  // a hairline of page between two rows. Bleed 1px of the card colour into the
  // next row of the same card: the neighbour paints the same colour, so the
  // overlap is invisible and the seam cannot appear at any zoom.
  ".cm-line.cm-callout:has(+ .cm-line.cm-callout)": {
    boxShadow:
      "0 1px 0 0 var(--callout-under-bg, var(--callout-bg, transparent))",
  },
  ".cm-line.cm-callout:has(+ .cm-block-shell.cm-callout-shell)": {
    boxShadow:
      "0 1px 0 0 var(--callout-under-bg, var(--callout-bg, transparent))",
  },
  ".cm-block-shell.cm-callout-shell:has(+ .cm-line.cm-callout)": {
    boxShadow:
      "0 1px 0 0 var(--callout-under-bg, var(--callout-bg, transparent))",
  },
  ".cm-block-shell.cm-callout-shell:has(+ .cm-block-shell.cm-callout-shell)": {
    boxShadow:
      "0 1px 0 0 var(--callout-under-bg, var(--callout-bg, transparent))",
  },
  ".cm-line.cm-callout-last:has(+ .cm-line.cm-callout)": {
    paddingBottom: "0",
    borderRadius: "0",
  },
  ".cm-line.cm-callout-last:has(+ .cm-block-shell)": {
    paddingBottom: "0",
    borderRadius: "0",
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
  ".cm-callout-under-note": {
    "--callout-under-color": "var(--sat-callout-note-border, var(--sat-state-info))",
    "--callout-under-bg":
      "var(--sat-callout-note-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-callout-under-abstract": {
    "--callout-under-color": "var(--sat-callout-abstract-border, var(--sat-state-info))",
    "--callout-under-bg":
      "var(--sat-callout-abstract-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-callout-under-info": {
    "--callout-under-color": "var(--sat-callout-info-border, var(--sat-state-info))",
    "--callout-under-bg":
      "var(--sat-callout-info-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-callout-under-todo": {
    "--callout-under-color": "var(--sat-callout-todo-border, var(--sat-state-info))",
    "--callout-under-bg":
      "var(--sat-callout-todo-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-callout-under-tip": {
    "--callout-under-color": "var(--sat-callout-tip-border, var(--sat-state-info))",
    "--callout-under-bg":
      "var(--sat-callout-tip-bg, color-mix(in oklch, var(--sat-state-info) 10%, transparent))",
  },
  ".cm-callout-under-success": {
    "--callout-under-color": "var(--sat-callout-success-border, var(--sat-state-success))",
    "--callout-under-bg":
      "var(--sat-callout-success-bg, color-mix(in srgb, var(--sat-state-success) 10%, transparent))",
  },
  ".cm-callout-under-question": {
    "--callout-under-color": "var(--sat-callout-question-border, var(--sat-state-warning))",
    "--callout-under-bg":
      "var(--sat-callout-question-bg, color-mix(in srgb, var(--sat-state-warning) 10%, transparent))",
  },
  ".cm-callout-under-warning": {
    "--callout-under-color": "var(--sat-callout-warning-border, var(--sat-state-warning))",
    "--callout-under-bg":
      "var(--sat-callout-warning-bg, color-mix(in srgb, var(--sat-state-warning) 10%, transparent))",
  },
  ".cm-callout-under-failure": {
    "--callout-under-color": "var(--sat-callout-failure-border, var(--sat-state-danger))",
    "--callout-under-bg":
      "var(--sat-callout-failure-bg, color-mix(in srgb, var(--sat-state-danger) 10%, transparent))",
  },
  ".cm-callout-under-danger": {
    "--callout-under-color": "var(--sat-callout-danger-border, var(--sat-state-danger))",
    "--callout-under-bg":
      "var(--sat-callout-danger-bg, color-mix(in srgb, var(--sat-state-danger) 10%, transparent))",
  },
  ".cm-callout-under-bug": {
    "--callout-under-color": "var(--sat-callout-bug-border, var(--sat-state-danger))",
    "--callout-under-bg":
      "var(--sat-callout-bug-bg, color-mix(in srgb, var(--sat-state-danger) 10%, transparent))",
  },
  ".cm-callout-under-example": {
    "--callout-under-color": "var(--sat-callout-example-border, var(--sat-accent-strong, var(--sat-accent-primary)))",
    "--callout-under-bg":
      "var(--sat-callout-example-bg, color-mix(in srgb, var(--sat-accent-strong, var(--sat-accent-primary)) 10%, transparent))",
  },
  ".cm-callout-under-quote": {
    "--callout-under-color": "var(--sat-callout-quote-border, var(--sat-text-muted))",
    "--callout-under-bg":
      "var(--sat-callout-quote-bg, color-mix(in srgb, var(--sat-text-muted) 10%, transparent))",
  },
});
