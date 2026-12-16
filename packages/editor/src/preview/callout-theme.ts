import { EditorView } from "@codemirror/view";
import {
  CALLOUT_CHIP_ACTIVE_CLASS,
  CALLOUT_RING_CLASS,
  CALLOUT_SOURCE_CLASS,
} from "./callout-chrome";
import { CALLOUTS } from "./callout-data";

/**
 * One class pair per documented type, derived from `CALLOUTS`: the row paints
 * the card it belongs to (`--callout-*`) and a nested callout paints its outer
 * card on the inset pseudo (`--callout-under-*`). A new type is one table row;
 * no selector is written by hand.
 */
function calloutTypeRules(): Record<string, Record<string, string>> {
  const rules: Record<string, Record<string, string>> = {};
  for (const [type, def] of Object.entries(CALLOUTS)) {
    rules[`.cm-callout-${type}`] = {
      "--callout-color": def.color,
      "--callout-bg": def.background,
    };
    rules[`.cm-callout-under-${type}`] = {
      "--callout-under-color": def.color,
      "--callout-under-bg": def.background,
    };
  }
  return rules;
}

/**
 * Callout presentation: every callout line carries the same card classes, so
 * the body stays editable markdown rendered by the normal pipeline (math,
 * tables, mermaid, embeds all work). The type class only supplies the
 * `--callout-*` custom properties; the card rules read them.
 */
export const CALLOUTS_THEME = EditorView.baseTheme({
  ".cm-line.cm-callout": {
    // Obsidian's `.callout`: no border by default, 12px/12px/12px/24px padding,
    // and the card inset per line until a widget shell takes over.
    paddingLeft: "24px",
    paddingRight: "12px",
    // A row inside a child callout shows the parent's card; the child's own
    // colours live on its inset pseudo element.
    backgroundColor: "var(--callout-under-bg, var(--callout-bg, var(--sat-callout-note-bg)))",
  },
  // Fenced code keeps its own card inside a callout — nested, inset by the
  // container's 16px so it never touches the callout border (Obsidian's
  // nesting). The card is a pseudo-element per line, stacked behind the text
  // by the line's own stacking context; only the fence's ends get corners and
  // vertical padding, so the block reads as one inset card.
  ".cm-line.cm-callout.cm-live-code": {
    position: "relative",
    zIndex: "0",
    // 24px container inset + the shared code-card padding on each side.
    paddingLeft:
      "calc(24px + var(--sat-editor-code-padding-inline, 16px))",
    paddingRight:
      "calc(12px + var(--sat-editor-code-padding-inline, 16px))",
  },
  ".cm-line.cm-callout.cm-live-code::before": {
    content: '""',
    position: "absolute",
    top: "0",
    bottom: "0",
    left: "24px",
    right: "12px",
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
    top: "0",
    borderTopLeftRadius:
      "var(--code-radius, var(--sat-editor-code-radius, var(--sat-radius-sm, 4px)))",
    borderTopRightRadius:
      "var(--code-radius, var(--sat-editor-code-radius, var(--sat-radius-sm, 4px)))",
  },
  ".cm-line.cm-callout.cm-live-code-end": {
    paddingBottom: "8px",
  },
  ".cm-line.cm-callout.cm-live-code-end::before": {
    bottom: "0",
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
  // A widget claimed by a callout carries `.cm-block-shell` on the kernel
  // frame itself; the shell — not the widget root — owns the card background,
  // border, and inset, so the widget keeps its own layout (the table's
  // add-strip gutters no longer cancel the callout inset). The frame theme owns
  // `display: flow-root` and border-box sizing; this rule only paints.
  ".cm-block-shell.cm-callout-shell": {
    backgroundColor: "var(--callout-under-bg, var(--callout-bg, var(--sat-callout-note-bg)))",
    paddingLeft: "24px",
    paddingRight: "12px",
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
  // Obsidian's display math is plain centered flow; the 1.25rem card padding
  // it carries standalone (a hover target of its own) becomes a visible gap
  // between callout paragraphs once the callout owns the hover chrome.
  ".cm-block-shell.cm-callout-shell .cm-math-block": {
    padding: "0",
  },
  // A block widget is inserted at the end of its source line, and that line
  // stays in the DOM as hidden source plus cursor buffers — a full empty row
  // above the shell (measured 26px inside a nested card). Hidden while it
  // carries no raw text: a caret on the line reveals the source, the shell
  // disappears, and this rule stops matching.
  ".cm-line.cm-callout:has(> span[contenteditable=\"false\"]):has(+ .cm-block-shell.cm-callout-shell)":
    {
      height: "0",
      lineHeight: "0",
      paddingTop: "0",
      paddingBottom: "0",
      overflow: "hidden",
    },
  ".cm-line.cm-callout:has(> span[contenteditable=\"false\"]):has(+ .cm-block-shell.cm-callout-shell) > .cm-widgetBuffer":
    {
      display: "none",
    },
  // A widget that closes the callout carries the card's bottom edge: the
  // kernel shell replaces the lines, so `cm-callout-last` never lands on them.
  ".cm-block-shell.cm-callout-shell-last": {
    paddingBottom: "12px",
    borderBottomLeftRadius: "var(--sat-radius-sm, 4px)",
    borderBottomRightRadius: "var(--sat-radius-sm, 4px)",
  },
  [`.${CALLOUT_RING_CLASS}`]: {
    position: "absolute",
    border: "1px solid var(--sat-layout-border)",
    borderRadius: "var(--sat-radius-sm, 4px)",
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
    paddingLeft: "40px",
    paddingRight: "28px",
  },
  ".cm-callout-nested-card::before": {
    content: '""',
    position: "absolute",
    top: "0",
    bottom: "0",
    left: "16px",
    right: "16px",
    zIndex: "-1",
    backgroundColor: "var(--callout-bg, var(--sat-callout-note-bg))",
  },
  ".cm-callout-nested-card.cm-callout-nested-first": {
    paddingTop: "6px",
  },
  ".cm-callout-nested-card.cm-callout-nested-first::before": {
    top: "0",
    borderTopLeftRadius: "var(--sat-radius-sm, 4px)",
    borderTopRightRadius: "var(--sat-radius-sm, 4px)",
  },
  ".cm-callout-nested-card.cm-callout-nested-last": {
    paddingBottom: "6px",
  },
  ".cm-callout-nested-card.cm-callout-nested-last::before": {
    bottom: "0",
    borderBottomLeftRadius: "var(--sat-radius-sm, 4px)",
    borderBottomRightRadius: "var(--sat-radius-sm, 4px)",
  },
  ".cm-callout-nested-card.cm-callout-nested-first.cm-callout-nested-last::before": {
    borderRadius: "var(--sat-radius-sm, 4px)",
  },
  ".cm-line.cm-callout-raw": {
    backgroundColor: "transparent",
  },
  ".cm-line.cm-callout-first": {
    paddingTop: "12px",
    borderTopLeftRadius: "var(--sat-radius-sm, 4px)",
    borderTopRightRadius: "var(--sat-radius-sm, 4px)",
  },
  ".cm-line.cm-callout-last": {
    paddingBottom: "12px",
    borderBottomLeftRadius: "var(--sat-radius-sm, 4px)",
    borderBottomRightRadius: "var(--sat-radius-sm, 4px)",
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
    gap: "4px",
    fontWeight: "600",
    fontSize: "0.9em",
    color: "var(--callout-color, var(--sat-callout-note-border))",
    userSelect: "none",
    cursor: "text",
  },
  // The header is an inline replacement of the whole line, so CodeMirror
  // pads it with cursor buffers on both sides — each one a full line box
  // (measured: 2 × line-height above and below the 23px title). The header
  // dispatches its own caret, and the caret on the line reveals the raw
  // source, so the buffers carry nothing here but 51px of air.
  ".cm-line.cm-callout:has(> .cm-callout-header) > .cm-widgetBuffer": {
    display: "none",
  },
  ".cm-callout-icon": {
    display: "inline-flex",
    alignItems: "center",
    color: "var(--callout-color, var(--sat-callout-note-border))",
  },
  ".cm-callout-header svg": {
    flexShrink: "0",
  },
  // Obsidian's `.callout-fold`: a 16px chevron immediately after the title
  // (no `margin-inline-start: auto`), rotated -90deg while collapsed. Only
  // authored `[!type]+`/`-` callouts render it.
  ".cm-callout-fold": {
    display: "inline-flex",
    alignItems: "center",
    cursor: "pointer",
    transition: "transform 120ms ease-out",
  },
  ".cm-callout-fold.is-collapsed": {
    transform: "rotate(-90deg)",
  },
  ".cm-callout-fold:hover": {
    opacity: "0.7",
  },
  ".cm-callout-folded": {
    color: "var(--sat-text-muted)",
    fontStyle: "italic",
    paddingLeft: "16px",
  },
  ...calloutTypeRules(),
});
