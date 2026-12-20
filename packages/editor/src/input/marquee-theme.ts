import { EditorView } from "@codemirror/view";

/** Class on the scroller root while a marquee drag is active. */
export const MARQUEE_ACTIVE_CLASS = "cm-marquee-active";
/** Class on the rubber-band rectangle element. */
export const MARQUEE_BOX_CLASS = "cm-marquee-box";

/**
 * Marquee selection chrome (ADR-0142). The tint and border come from the
 * shared `--sat-*` editor tokens so every theme paints the same translucent
 * box as the widget selection overlay; native user-select is suppressed while
 * the drag owns the pointer.
 */
export const MARQUEE_THEME = EditorView.baseTheme({
  [`.${MARQUEE_ACTIVE_CLASS}`]: {
    cursor: "default",
  },
  [`.${MARQUEE_ACTIVE_CLASS} .cm-content`]: {
    userSelect: "none",
    WebkitUserSelect: "none",
  },
  [`.${MARQUEE_ACTIVE_CLASS} .cm-block-frame`]: {
    userSelect: "none",
    WebkitUserSelect: "none",
  },
  [`.${MARQUEE_ACTIVE_CLASS} .cm-block-frame *`]: {
    userSelect: "none",
    WebkitUserSelect: "none",
  },
  [`.${MARQUEE_ACTIVE_CLASS} .cm-line`]: {
    userSelect: "none",
    WebkitUserSelect: "none",
  },
  [`.${MARQUEE_BOX_CLASS}`]: {
    position: "absolute",
    zIndex: "4",
    pointerEvents: "none",
    boxSizing: "border-box",
    backgroundColor: "var(--sat-editor-selection)",
    border: "1px solid var(--sat-editor-accent)",
    borderRadius: "var(--sat-radius-sm)",
  },
});
