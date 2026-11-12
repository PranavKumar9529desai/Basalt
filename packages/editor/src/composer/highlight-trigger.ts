import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import {
  isHighlightBlockedAt,
  isOpeningHighlightDelimiter,
} from "../input/formatting";
import { HIGHLIGHT_COLOR_FLOW_ID } from "./highlight-flow";
import { openComposerSession } from "./session";

/**
 * Obsidian 1.14 parity: typing an **opening** `==` offers the highlight
 * palette. The pair that closes a highlight is not a request for a color, so
 * it never opens the palette.
 *
 * "Opening" is decided by the delimiter parity on the line before the pair:
 * an even number of `==` delimiters precedes it. The delimiter engine uses the
 * same rule to decide whether the second stroke creates the closing pair, so
 * the two can never disagree.
 *
 * `input.type` only: paste/undo that happen to leave `==` under the caret are
 * not "typing ==" and must not pop a palette. Code and math are excluded.
 */
class HighlightColorTrigger {
  private scheduled = false;
  private destroyed = false;

  constructor(private readonly view: EditorView) {}

  update(update: ViewUpdate): void {
    if (!update.docChanged) return;
    if (!update.transactions.some((tr) => tr.isUserEvent("input.type"))) {
      return;
    }
    if (!this.openedHighlight(update)) return;
    this.schedule();
  }

  destroy(): void {
    this.destroyed = true;
  }

  private atTypedPair(state: EditorView["state"]): boolean {
    const head = state.selection.main.head;
    if (state.sliceDoc(Math.max(0, head - 2), head) !== "==") return false;
    return !isHighlightBlockedAt(state, head);
  }

  private openedHighlight(update: ViewUpdate): boolean {
    if (!this.atTypedPair(update.state)) return false;
    const start = update.startState;
    const preCaret = start.selection.main.head;
    const pairStart =
      start.sliceDoc(Math.max(0, preCaret - 1), preCaret) === "="
        ? preCaret - 1
        : preCaret;
    // A `==` typed immediately after an existing pair (typing the closing
    // delimiter out of habit) is not an opening, however the parity counts —
    // the engine leaves it as a single character for the same reason.
    if (start.sliceDoc(Math.max(0, pairStart - 2), pairStart) === "==") {
      return false;
    }
    return isOpeningHighlightDelimiter(start, pairStart);
  }

  /** CodeMirror forbids dispatch during an update; open on the next task. */
  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    setTimeout(() => {
      this.scheduled = false;
      if (this.destroyed) return;
      if (!this.atTypedPair(this.view.state)) return;
      openComposerSession(this.view, HIGHLIGHT_COLOR_FLOW_ID);
    }, 0);
  }
}

export const highlightColorTrigger = ViewPlugin.fromClass(HighlightColorTrigger);
