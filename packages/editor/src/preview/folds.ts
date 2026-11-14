/**
 * Fold authority: one place that answers "is this line foldable, and to where".
 *
 * Obsidian registers custom `foldService`s for indentation, headings, and
 * frontmatter, and consults them before the syntax-tree fallback. Basalt keeps
 * the stock tree fallback (headings, paragraphs, quotes, tables, fences) and
 * adds the indentation provider behind a facet, so a future "fold indent"
 * setting is a predicate rather than a second fold implementation.
 */
import {
  EditorState,
  Facet,
  Prec,
  StateEffect,
  countColumn,
  type Extension,
} from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  codeFolding,
  foldEffect,
  foldService,
  foldState,
  foldable,
} from "@codemirror/language";

export interface FoldProvider {
  id: string;
  /** Higher runs first. */
  priority: number;
  /** Settings hook; a disabled provider behaves as if it were absent. */
  enabled?(state: EditorState): boolean;
  range(
    state: EditorState,
    lineStart: number,
    lineEnd: number,
  ): { from: number; to: number } | null;
}

/** A line whose fold is owned by a widget (a callout header). Generic fold
 *  chrome must not offer a second control for it. */
export type FoldOwner = (
  state: EditorState,
  lineStart: number,
  lineEnd: number,
) => boolean;

export const foldProviderFacet: Facet<FoldProvider, readonly FoldProvider[]> =
  Facet.define<FoldProvider>();

export const foldOwnedFacet: Facet<
  FoldOwner,
  readonly FoldOwner[]
> = Facet.define<FoldOwner>();

/**
 * A single indented block cannot be allowed to make one viewport scan walk the
 * whole document, so the forward scan stops here. Obsidian has no cap; the
 * divergence is deliberate and observable: a block indented deeper than its
 * start line for more than 2000 lines folds only the first 2000, and the
 * remaining lines stay unfolded.
 */
const MAX_INDENT_SCAN_LINES = 2000;

/** Column of the first non-whitespace character, or -1 for a blank line.
 *  Tabs are counted with the editor's `tabSize`, not as one column. */
function firstNonWhitespaceColumn(state: EditorState, text: string): number {
  const at = text.search(/\S/);
  if (at === -1) return -1;
  return countColumn(text.slice(0, at), state.facet(EditorState.tabSize));
}

/**
 * Obsidian's indentation fold: the rest of the following block whose lines are
 * indented deeper than this line. Blank lines never end the block — they
 * belong to whichever block surrounds them.
 */
export const indentationFold: FoldProvider = {
  id: "indent",
  priority: 0,
  range(state, lineStart, lineEnd) {
    const line = state.doc.lineAt(lineStart);
    const base = firstNonWhitespaceColumn(state, line.text);
    if (base < 0) return null;

    let lastTo: number | null = null;
    const stop = Math.min(
      state.doc.lines,
      line.number + MAX_INDENT_SCAN_LINES,
    );
    for (let number = line.number + 1; number <= stop; number++) {
      const next = state.doc.line(number);
      const column = firstNonWhitespaceColumn(state, next.text);
      if (column === -1) continue;
      if (column <= base) break;
      lastTo = next.to;
    }
    return lastTo === null ? null : { from: lineEnd, to: lastTo };
  },
};

function compositeFoldService(
  state: EditorState,
  lineStart: number,
  lineEnd: number,
): { from: number; to: number } | null {
  const providers = state.facet(foldProviderFacet);
  const ordered =
    providers.length > 1
      ? [...providers].sort((a, b) => b.priority - a.priority)
      : providers;
  for (const provider of ordered) {
    if (provider.enabled && !provider.enabled(state)) continue;
    const range = provider.range(state, lineStart, lineEnd);
    if (range) return range;
  }
  return null;
}

/** True when a fold owner claims this line's fold affordance. */
export function isFoldOwned(
  state: EditorState,
  lineStart: number,
  lineEnd: number,
): boolean {
  for (const owned of state.facet(foldOwnedFacet)) {
    if (owned(state, lineStart, lineEnd)) return true;
  }
  return false;
}

/**
 * Fold targets for every line in `[from, to]`: provider-aware `foldable`
 * (which already runs the facet before the tree fallback), minus owned lines.
 * Sorted and de-duplicated.
 */
export function collectFoldTargets(
  state: EditorState,
  from: number,
  to: number,
): { from: number; to: number }[] {
  const first = state.doc.lineAt(Math.max(0, Math.min(from, state.doc.length)));
  const last = state.doc.lineAt(Math.max(0, Math.min(to, state.doc.length)));
  const targets = new Map<string, { from: number; to: number }>();

  for (let number = first.number; number <= last.number; number++) {
    const line = state.doc.line(number);
    if (isFoldOwned(state, line.from, line.to)) continue;
    const range = foldable(state, line.from, line.to);
    if (!range) continue;
    targets.set(`${range.from}:${range.to}`, range);
  }

  return [...targets.values()].sort((a, b) => a.from - b.from || a.to - b.to);
}

/**
 * Provider-aware "Fold all". Mirrors `@codemirror/language`'s `foldAll`: walk
 * line blocks, fold each foldable one, and jump past the range just folded so
 * its interior is not folded again.
 *
 * Owned lines advance one line instead of their range: a callout header's
 * stock range covers the whole callout, and skipping it would hide the body
 * from the scan.
 */
export function foldAllTargets(view: EditorView): boolean {
  const state = view.state;
  const effects: StateEffect<unknown>[] = [];

  for (let pos = 0; pos < state.doc.length; ) {
    const block = view.lineBlockAt(pos);
    const line = state.doc.lineAt(block.from);
    const range = isFoldOwned(state, line.from, line.to)
      ? null
      : foldable(state, line.from, line.to);
    if (range) effects.push(foldEffect.of(range));
    pos = (range ? view.lineBlockAt(range.to) : block).to + 1;
  }

  if (effects.length === 0) return false;
  if (!state.field(foldState, false)) {
    effects.push(StateEffect.appendConfig.of(codeFolding()));
  }
  view.dispatch({ effects });
  return true;
}

/** Fold providers + the composite service. Installed with the indicator so
 *  edit and reading mode share one fold authority. */
export const foldsExtension: Extension = [
  foldProviderFacet.of(indentationFold),
  Prec.high(foldService.of(compositeFoldService)),
];
