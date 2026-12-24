/**
 * Deep CodeMirror extension for unified search & cross-leaf highlighting (ADR-0127).
 *
 * Renders a 2px accent left rail on matched lines and tight word-hugging
 * pills on matched spans.
 */

import { Range, StateEffect, StateField, type Text } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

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

function buildRevealDecorations(
  doc: Text,
  focus: RevealFocus | null,
): DecorationSet {
  if (!focus || focus.line <= 0 || doc.lines <= 0) {
    return Decoration.none;
  }
  const ranges: Range<Decoration>[] = [];
  const lineNo = Math.max(1, Math.min(focus.line, doc.lines));
  const line = doc.line(lineNo);
  ranges.push(Decoration.line({ class: "cm-search-match-line" }).range(line.from));
  for (const h of [...focus.highlights].sort((a, b) => a.start - b.start)) {
    const from = line.from + h.start;
    const to = line.from + h.end;
    if (from >= line.from && to <= line.to && from < to) {
      ranges.push(
        Decoration.mark({ class: "cm-search-match-inline" }).range(from, to),
      );
    }
  }
  return Decoration.set(ranges, true);
}

function buildViewportMatcherDecorations(
  view: EditorView,
  matcher: TextMatcherFn | null,
): DecorationSet {
  if (!matcher || view.state.doc.length === 0) return Decoration.none;
  const ranges: Range<Decoration>[] = [];
  for (const vr of view.visibleRanges) {
    const slice = view.state.doc.sliceString(vr.from, vr.to);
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
    let focusChanged = tr.docChanged;

    for (const e of tr.effects) {
      if (e.is(setRevealFocus)) {
        focus = e.value;
        focusChanged = true;
      } else if (e.is(setCrossLeafMatcher)) {
        matcher = e.value;
      }
    }

    if (!focusChanged && matcher === state.matcher) return state;
    return {
      focus,
      matcher,
      decorations: buildRevealDecorations(tr.state.doc, focus),
    };
  },
  provide: (f) => EditorView.decorations.from(f, (s) => s.decorations),
});

export const crossLeafHighlightPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      const matcher = view.state.field(matchHighlightField, false)?.matcher ?? null;
      this.decorations = buildViewportMatcherDecorations(view, matcher);
    }
    update(update: ViewUpdate) {
      const matcherChanged = update.transactions.some((tr) =>
        tr.effects.some((e) => e.is(setCrossLeafMatcher)),
      );
      if (update.docChanged || update.viewportChanged || matcherChanged) {
        const matcher =
          update.state.field(matchHighlightField, false)?.matcher ?? null;
        this.decorations = buildViewportMatcherDecorations(update.view, matcher);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

export const matchHighlightTheme = EditorView.baseTheme({
  ".cm-search-match-line": {
    boxShadow: "inset 2px 0 0 var(--sat-accent-fill)",
  },
  ".cm-search-match-inline": {
    backgroundColor:
      "color-mix(in oklch, var(--sat-accent-fill) 28%, transparent)",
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
  return [matchHighlightField, crossLeafHighlightPlugin, matchHighlightTheme];
}
