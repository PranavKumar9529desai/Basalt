// ---------------------------------------------------------------------------
// Theme — baseTheme CSS and CM6 style/decoration data for TableBlockWidget
// ---------------------------------------------------------------------------

import { EditorView } from "@codemirror/view";

export const TABLE_BLOCK_THEME = EditorView.baseTheme({
  ".cm-table-block": {
    position: "relative",
    padding: "0.5rem 0",
    overflowX: "auto",
    maxWidth: "100%",
    width: "100%",
  },
  // Obsidian: `.table-wrapper { width: fit-content }` — the table is sized by
  // its content (capped by the readable width), never stretched to fill it.
  // A wide table keeps readable columns and scrolls inside `.cm-table-block`
  // instead of compressing them.
  ".cm-table-block table.cm-table-rendered": {
    width: "fit-content",
    maxWidth: "none",
    borderCollapse: "collapse",
    fontFamily: "inherit",
    // Obsidian `--table-text-size: var(--font-text-size)` — tables do not
    // shrink relative to body text.
    fontSize: "inherit",
    margin: "0.25rem 0",
  },
  ".cm-table-block th": {
    fontWeight: "700",
    textAlign: "left",
    padding: "4px 8px",
    border: "1px solid var(--sat-table-border, var(--sat-layout-border))",
    color: "var(--sat-table-header-color, var(--sat-text-primary))",
    // Obsidian resets the editor's word-breaking on the table widget
    // (`white-space/overflow-wrap/word-break: normal`). `.cm-content` carries
    // CM6's `.cm-lineWrapping` (`overflow-wrap: anywhere`, `word-break:
    // break-word`), which inherits into cells and lets a squeezed column break
    // mid-word ("Analogu/e", "data.c/sv"). Resetting restores min-content =
    // widest word, so a column can never be narrower than its longest word.
    whiteSpace: "normal",
    overflowWrap: "normal",
    wordBreak: "normal",
    // Obsidian `--table-column-min-width: 6ch`.
    minWidth: "6ch",
  },
  ".cm-table-block td": {
    // Digits must not shift column width between rows.
    fontVariantNumeric: "tabular-nums",
    padding: "4px 8px",
    border: "1px solid var(--sat-table-border, var(--sat-layout-border))",
    verticalAlign: "top",
    whiteSpace: "normal",
    overflowWrap: "normal",
    wordBreak: "normal",
    minWidth: "6ch",
  },
  ".cm-table-block th code, .cm-table-block td code": {
    fontFamily: "var(--sat-font-mono)",
    fontSize: "0.9em",
  },
  ".cm-table-block .cm-table-media": {
    maxWidth: "100%",
    maxHeight: "360px",
    borderRadius: "var(--sat-radius-md, 6px)",
    verticalAlign: "middle",
    whiteSpace: "normal",
  },
  ".cm-table-block img.cm-table-media": {
    cursor: "pointer",
  },
  ".cm-table-block tr.cm-table-row-alt td": {
    background: "var(--sat-surface-2)",
  },
  ".cm-table-block .cm-table-link": {
    color: "var(--sat-accent-primary)",
    cursor: "pointer",
  },
  ".cm-table-block .cm-table-link:hover": {
    textDecoration: "underline",
  },
  ".cm-table-btn-code": {
    position: "absolute",
    top: "6px",
    right: "8px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "24px",
    height: "24px",
    borderRadius: "var(--sat-radius-md, 6px)",
    background: "var(--sat-surface-2)",
    border: "1px solid var(--sat-layout-border)",
    color: "var(--sat-text-muted)",
    cursor: "pointer",
    transition: "color 150ms ease, background-color 150ms ease",
    zIndex: "10",
  },
  ".cm-table-btn-code:hover": {
    color: "var(--sat-accent-fill)",
    background: "var(--sat-surface-3, rgba(255, 255, 255, 0.16))",
  },
  // The add strips sit in gutters the widget reserves for them (Obsidian:
  // `.cm-table-widget { padding: 16px; margin: 0 -16px }`), so they ride the
  // table's own edge without widening the text column.
  ".cm-table-block.cm-table-interactive": {
    margin: "0 -22px",
    padding: "8px 22px 22px",
    width: "auto",
    maxWidth: "none",
    boxSizing: "border-box",
  },
  // Inside a container shell the negative margin would cancel the callout's
  // inset and the padding box would escape the card. Keep the right/bottom
  // gutters on the widget (its `overflow-x` scroll box is what clips the
  // strips, so they cannot live outside it) and drop only the part that
  // shifts the table: the left gutter and the negative margin.
  ".cm-block-shell > .cm-table-block.cm-table-interactive": {
    margin: "0",
    padding: "8px 22px 22px 0",
    width: "auto",
    maxWidth: "100%",
  },
  // Interactive tables keep the table box flush with the container so the
  // edge strips line up with the grid; the widget's padding owns the rhythm.
  ".cm-table-block.cm-table-interactive table.cm-table-rendered": {
    margin: "0",
  },
  // Obsidian `.table-wrapper { width: fit-content }` — the container is the
  // table's box, so the strips' `100%` resolves to the table edge, not to the
  // readable line width.
  ".cm-table-container": {
    position: "relative",
    display: "inline-block",
    width: "fit-content",
    maxWidth: "100%",
  },
  // Obsidian `.table-col-btn`: invisible full-height strip on the right edge.
  ".cm-table-btn-col": {
    position: "absolute",
    top: "0",
    left: "100%",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "22px",
    height: "100%",
    flex: "0 0 auto",
    padding: "0",
    background: "transparent",
    border: "1px solid transparent",
    color: "var(--sat-text-muted, #94a3b8)",
    cursor: "e-resize",
    opacity: "0",
    transition: "opacity 100ms ease, background-color 100ms ease",
    zIndex: "10",
  },
  // Obsidian `.table-row-btn`: invisible full-width strip on the bottom edge.
  ".cm-table-btn-row": {
    position: "absolute",
    top: "100%",
    left: "0",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    height: "22px",
    padding: "0",
    background: "transparent",
    border: "1px solid transparent",
    color: "var(--sat-text-muted, #94a3b8)",
    cursor: "s-resize",
    opacity: "0",
    transition: "opacity 100ms ease, background-color 100ms ease",
    zIndex: "10",
  },
  ".cm-table-btn-col:hover, .cm-table-btn-col:focus-visible, .cm-table-btn-row:hover, .cm-table-btn-row:focus-visible":
    {
      opacity: "1",
      background: "var(--sat-surface-2)",
      borderColor: "var(--sat-layout-border)",
    },
  // The icon is its own hover target; the tooltip reveal below keys off it.
  ".cm-table-add-icon": {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "18px",
    height: "18px",
    borderRadius: "var(--sat-radius-sm, 4px)",
  },
  // Chip tooltips (same `data-tooltip` convention as the floating toolbar).
  // They hang into the table box, never outside the reserved gutter, so a
  // hover can never add scrollable overflow to `.cm-table-block`.
  ".cm-table-btn-col[data-tooltip]::after, .cm-table-btn-row[data-tooltip]::after":
    {
      content: "attr(data-tooltip)",
      position: "absolute",
      padding: "3px 7px",
      backgroundColor: "var(--sat-surface-2)",
      color: "var(--sat-text-primary)",
      border: "1px solid var(--sat-layout-border)",
      borderRadius: "var(--sat-radius-sm, 4px)",
      fontSize: "var(--sat-type-label, 0.72em)",
      fontWeight: "500",
      whiteSpace: "nowrap",
      boxShadow: "0 4px 12px rgba(0, 0, 0, 0.4)",
      pointerEvents: "none",
      opacity: "0",
      visibility: "hidden",
      transition: "opacity 100ms ease, visibility 100ms ease",
      zIndex: "12",
    },
  ".cm-table-btn-col[data-tooltip]::after": {
    right: "calc(100% + 8px)",
    top: "50%",
    transform: "translateY(-50%)",
  },
  ".cm-table-btn-row[data-tooltip]::after": {
    left: "50%",
    bottom: "calc(100% + 8px)",
    transform: "translateX(-50%)",
  },
  // The "+" itself is the tooltip trigger. The strip stays the hit target for
  // the action, but the label only appears while the pointer is over the icon,
  // not while it slides along the whole table edge.
  ".cm-table-btn-col:has(.cm-table-add-icon:hover)::after, .cm-table-btn-col:focus-visible::after, .cm-table-btn-row:has(.cm-table-add-icon:hover)::after, .cm-table-btn-row:focus-visible::after":
    {
      opacity: "1",
      visibility: "visible",
    },
  '.cm-table-block th[contenteditable="plaintext-only"]:focus, .cm-table-block td[contenteditable="plaintext-only"]:focus, .cm-table-block th[contenteditable="true"]:focus, .cm-table-block td[contenteditable="true"]:focus':
    {
      outline: "2px solid var(--sat-accent-primary, #60a5fa)",
      outlineOffset: "-1px",
      background: "var(--sat-surface-2, rgba(255, 255, 255, 0.04))",
      borderRadius: "2px",
    },
});
