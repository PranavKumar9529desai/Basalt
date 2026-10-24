/**
 * Fold commands scoped to what is on screen (plus the selection). A
 * document-wide `foldAll` would walk every foldable line and violate the
 * window invariant; these helpers only consider visible line blocks and the
 * selection's lines.
 */
import { foldEffect, foldable, foldedRanges, unfoldEffect } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import type { StateEffect } from "@codemirror/state";

function lineRanges(view: EditorView): { from: number; to: number }[] {
  const ranges = [...view.visibleRanges];
  for (const selection of view.state.selection.ranges) {
    ranges.push({
      from: view.state.doc.lineAt(selection.from).from,
      to: view.state.doc.lineAt(selection.to).to,
    });
  }
  return ranges;
}

export function foldVisible(view: EditorView): void {
  const effects: StateEffect<unknown>[] = [];
  for (const range of lineRanges(view)) {
    let line = view.state.doc.lineAt(range.from);
    const last = view.state.doc.lineAt(range.to).number;
    while (line.number <= last) {
      const fold = foldable(view.state, line.from, line.to);
      if (fold) effects.push(foldEffect.of(fold));
      if (line.number >= last || line.to >= view.state.doc.length) break;
      line = view.state.doc.line(line.number + 1);
    }
  }
  if (effects.length > 0) view.dispatch({ effects });
}

export function unfoldVisible(view: EditorView): void {
  const effects: StateEffect<unknown>[] = [];
  const ranges = lineRanges(view);
  for (const range of ranges) {
    foldedRanges(view.state).between(range.from, range.to, (from, to) => {
      effects.push(unfoldEffect.of({ from, to }));
    });
  }
  if (effects.length > 0) view.dispatch({ effects });
}
