//! Match decorations: a single-line highlight marking the matched line plus
//! inline marks for each query hit, delivered through a decoded StateField so
//! the preview view can swap them per navigation.

import { Range, StateEffect, StateField, type Text } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";
import type { Highlight } from "../../types";

/** Line + inline highlights for the current match in the preview doc. */
export function buildDecorations(
  doc: Text,
  matchLine: number,
  highlights: Highlight[],
): DecorationSet {
  if (matchLine <= 0) return Decoration.none;
  const ranges: Range<Decoration>[] = [];
  const lineNo = Math.max(1, Math.min(matchLine, doc.lines));
  const line = doc.line(lineNo);
  ranges.push(
    Decoration.line({
      class: "cm-search-match-line",
    }).range(line.from),
  );
  const lineText = line.text;
  const merged: Highlight[] = [];
  for (const h of [...highlights].sort((a, b) => a.start - b.start)) {
    const start = Math.max(0, h.start);
    const end = Math.min(lineText.length, h.end);
    if (start >= end) continue;
    const prev = merged[merged.length - 1];
    if (
      prev &&
      (start <= prev.end || /^\s+$/.test(lineText.slice(prev.end, start)))
    ) {
      prev.end = Math.max(prev.end, end);
    } else {
      merged.push({ start, end });
    }
  }
  for (const h of merged) {
    const from = line.from + h.start;
    const to = line.from + h.end;
    if (from >= line.from && to <= line.to && from < to) {
      ranges.push(
        Decoration.mark({
          class: "cm-search-match-inline",
        }).range(from, to),
      );
    }
  }
  return Decoration.set(ranges);
}

export const setMatchDeco = StateEffect.define<DecorationSet>();

export const matchDecoField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(value, tr) {
    if (tr.docChanged) return value.map(tr.changes.desc);
    for (const e of tr.effects) {
      if (e.is(setMatchDeco)) return e.value;
    }
    return value;
  },
  provide: (f) => EditorView.decorations.from(f),
});
