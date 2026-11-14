/**
 * Raw-reveal height reservation — the box a rendered embed occupied, held
 * open while its source is on screen so revealing it does not shift the page
 * (Obsidian 1.14.4 `reservedHeight`/`textRowHeight`, `entry.js:107443-107462`;
 * spacer rendering `entry.js:185018-185032`).
 *
 * Two shapes: a whole-line embed gets a block gap at the line end (the raw
 * text line still draws, so the gap is `reservedHeight - textRowHeight`); an
 * embed inside a line gets a zero-width inline strut at the span start.
 *
 * Kept apart from the widgets: the measurement runs before the reveal, when
 * the widget is still on screen, and the spacer is emitted later by the
 * decoration walk from state alone.
 */
import type { EditorState } from "@codemirror/state";
import { EditorView, WidgetType } from "@codemirror/view";
import { embedRawModeField } from "./embed-state";

export const EMBED_RAW_SPACER_THEME = EditorView.baseTheme({
  ".cm-embed-reveal-gap": {
    pointerEvents: "none",
    userSelect: "none",
  },
  ".cm-embed-reveal-spacer": {
    display: "inline-block",
    width: "0",
    verticalAlign: "bottom",
    pointerEvents: "none",
    userSelect: "none",
  },
});

/**
 * Measure the box to hold before the source replaces the widget. A whole-line
 * embed's block height is authoritative; otherwise the line box at the span is
 * (for an inline replaced element it is the element's own height). Both can be
 * 0 before the view measures — jsdom always, a lazy image sometimes — so the
 * widget's own estimate is the floor.
 */
export function measureEmbedReserve(
  view: EditorView,
  from: number,
  to: number,
  estimatedHeight: number,
): { reservedHeight: number; textRowHeight: number } {
  const line = view.state.doc.lineAt(from);
  const alone =
    view.state.sliceDoc(line.from, from).trim() === "" &&
    view.state.sliceDoc(to, line.to).trim() === "";
  let measured = alone ? view.lineBlockAt(from).height : 0;
  if (measured <= 0) {
    const coords = view.coordsAtPos(from, 1);
    measured = coords ? coords.bottom - coords.top : 0;
  }
  return {
    reservedHeight: Math.max(measured, estimatedHeight, 1),
    textRowHeight: view.defaultLineHeight,
  };
}

/** Zero-content strut that holds a raw-revealed embed's box open. */
class EmbedRevealSpacer extends WidgetType {
  constructor(
    private readonly height: number,
    private readonly block: boolean,
  ) {
    super();
  }

  eq(other: EmbedRevealSpacer): boolean {
    return other.height === this.height && other.block === this.block;
  }

  get estimatedHeight(): number {
    return this.height;
  }

  toDOM(): HTMLElement {
    const el = document.createElement(this.block ? "div" : "span");
    el.className = this.block ? "cm-embed-reveal-gap" : "cm-embed-reveal-spacer";
    el.style.height = `${this.height}px`;
    return el;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/**
 * Where the spacer for the currently revealed embed goes: a block gap at the
 * line end when the embed owned its line, an inline strut at the raw span's
 * start otherwise. Null when no height was reserved, or when subtraction
 * leaves nothing.
 */
export function embedRawSpacer(
  state: EditorState,
): { at: number; block: boolean; widget: WidgetType } | null {
  const raw = state.field(embedRawModeField, false);
  if (!raw || !raw.reservedHeight) return null;
  const line = state.doc.lineAt(raw.from);
  const alone =
    state.sliceDoc(line.from, raw.from).trim() === "" &&
    state.sliceDoc(raw.to, line.to).trim() === "";
  const height = alone
    ? Math.max(0, raw.reservedHeight - (raw.textRowHeight ?? 0))
    : raw.reservedHeight;
  if (height <= 0) return null;
  return {
    at: alone ? line.to : raw.from,
    block: alone,
    widget: new EmbedRevealSpacer(height, alone),
  };
}
