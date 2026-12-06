//! Deep CodeMirror extension for unified search & cross-leaf highlighting (ADR-0127).
//!
//! Renders a 2px accent left rail on matched lines and tight word-hugging
//! pills on matched spans.

import { Range, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

export interface MatchSpan {
  start: number;
  end: number;
}

export interface RevealFocus {
  line: number;
  highlights: MatchSpan[];
}

export type TextMatcherFn = (text: string) => MatchSpan[];

export const setRevealFocus = StateEffect.define<RevealFocus | null>();
export const setCrossLeafMatcher = StateEffect.define<TextMatcherFn | null>();

interface HighlightState {
  focus: RevealFocus | null;
  matcher: TextMatcherFn | null;
  decorations: DecorationSet;
}

function buildMatchDecorations(
  view: EditorView | null,
  doc: import("@codemirror/state").Text,
  focus: RevealFocus | null,
  matcher: TextMatcherFn | null,
): DecorationSet {
  const ranges: Range<Decoration>[] = [];

  if (focus && focus.line > 0 && doc.lines > 0) {
    const lineNo = Math.max(1, Math.min(focus.line, doc.lines));
    const line = doc.line(lineNo);
    ranges.push(
      Decoration.line({ class: "cm-search-match-line" }).range(line.from),
    );
    for (const h of [...focus.highlights].sort((a, b) => a.start - b.start)) {
      const from = line.from + h.start;
      const to = line.from + h.end;
      if (from >= line.from && to <= line.to && from < to) {
        ranges.push(
          Decoration.mark({ class: "cm-search-match-inline" }).range(from, to),
        );
      }
    }
  }

  if (matcher && doc.length > 0) {
    const visibleRanges = view?.visibleRanges ?? [{ from: 0, to: Math.min(doc.length, 20_000) }];
    for (const vr of visibleRanges) {
      const slice = doc.sliceString(vr.from, vr.to);
      for (const h of matcher(slice)) {
        const from = vr.from + h.start;
        const to = vr.from + h.end;
        if (from >= vr.from && to <= vr.to && from < to) {
          ranges.push(
            Decoration.mark({ class: "cm-search-match-inline" }).range(from, to),
          );
        }
      }
    }
  }

  return Decoration.set(ranges, true);
}

export const matchHighlightField = StateField.define<HighlightState>({
  create: () => ({
    focus: null,
    matcher: null,
    decorations: Decoration.none,
  }),
  update(state, tr) {
    let focus = state.focus;
    let matcher = state.matcher;
    let changed = tr.docChanged;

    for (const e of tr.effects) {
      if (e.is(setRevealFocus)) {
        focus = e.value;
        changed = true;
      } else if (e.is(setCrossLeafMatcher)) {
        matcher = e.value;
        changed = true;
      }
    }

    if (!changed) return state;
    return {
      focus,
      matcher,
      decorations: buildMatchDecorations(null, tr.state.doc, focus, matcher),
    };
  },
  provide: (f) => EditorView.decorations.from(f, (s) => s.decorations),
});

export const matchHighlightTheme = EditorView.baseTheme({
  ".cm-search-match-line": {
    boxShadow: "inset 2px 0 0 var(--sat-accent-fill)",
  },
  ".cm-search-match-inline": {
    backgroundColor:
      "color-mix(in srgb, var(--sat-accent-fill) 28%, transparent)",
    color: "var(--sat-text-primary)",
    borderRadius: "3px",
    padding: "0 2px",
    margin: "0 -2px",
  },
  ".cm-live-tag .cm-search-match-inline": {
    backgroundColor: "transparent",
    color: "inherit",
    fontWeight: "700",
  },
});

export function matchHighlightExtension() {
  return [matchHighlightField, matchHighlightTheme];
}
