/**
 * Live Preview — the range-collector factory the walk writes into.
 */
import type { Range } from "@codemirror/state";
import { Decoration, type DecorationSet } from "@codemirror/view";
import type { DecorationCollector, RevealSpan } from "../types";
import { rebuildStats } from "../../perf/rebuild-stats";

const lineDecoCache = new Map<string, Decoration>();
function getLineDeco(className: string): Decoration {
  let deco = lineDecoCache.get(className);
  if (!deco) {
    deco = Decoration.line({ class: className });
    lineDecoCache.set(className, deco);
  }
  return deco;
}

const markDecoCache = new Map<string, Decoration>();
function getMarkDeco(className: string): Decoration {
  let deco = markDecoCache.get(className);
  if (!deco) {
    deco = Decoration.mark({ class: className });
    markDecoCache.set(className, deco);
  }
  return deco;
}

/** Concealment is a widget-less replace — one stateless instance serves every
 *  range (a widget would have to render nothing, and a mark leaves the text in
 *  the DOM with no geometry CodeMirror can trust). */
const hideDeco = Decoration.replace({});

/**
 * @param limit When the parse tree is partial, ranges at or past this offset
 *   may belong to a truncated construct (an unclosed fence, half a table) —
 *   drop them here so the walk can still decorate everything before it. The
 *   idle scheduler re-walks as the tree grows, so coverage converges.
 * @param opts.inlineOnly Inline tier: keep the ranges the inline provider
 *   renders (marks and concealments) and the replace spans concealment
 *   filtering needs, but emit no block widget range and count no widget.
 */
export function makeCollector(
  limit = Number.POSITIVE_INFINITY,
  opts: { inlineOnly?: boolean } = {},
) {
  const inlineOnly = opts.inlineOnly ?? false;
  const decorations: Range<Decoration>[] = [];
  const inlineRanges: Range<Decoration>[] = [];
  const blockRanges: Range<Decoration>[] = [];
  // Every reveal-eligible span met by the walk, emitted or not.
  const revealSpans: RevealSpan[] = [];
  // Ranges that are atoms for cursor motion: multi-line block-widget replaces
  // (HTML, frontmatter) and every concealed run. Single-line widgets (HR,
  // callout/code headers) stay non-atomic so the caret can still land on them
  // to reveal + edit.
  const replaces: Range<Decoration>[] = [];
  // Concealments wait here until `finish()`: a hide that lands inside a
  // widget's replace span (the `!` of `![[asset]]`, where the widget owns the
  // whole embed) must be dropped, because two replace decorations over one
  // range render as a broken line. The widget is emitted after the marker that
  // covers it, so this can only be settled once the whole walk has run.
  const hides: Range<Decoration>[] = [];
  const replaceSpans: { from: number; to: number }[] = [];

  /** Every emitted range is counted: the walk's output volume is the number
   *  CM then compares against last frame. Widget-bearing ranges are counted
   *  separately so "walk built widgets" and "DOM was rebuilt" stay distinct. */
  function emit(range: Range<Decoration>, widget: boolean): void {
    // The inline tier emits no block widget: the block tier already owns
    // that output and its count.
    if (widget && inlineOnly) return;
    decorations.push(range);
    (widget ? blockRanges : inlineRanges).push(range);
    rebuildStats.ranges += 1;
    if (widget) rebuildStats.widgetRanges += 1;
  }

  /** Concealments that survive the replace spans — disjoint by construction:
   *  a hide never intersects a widget's span, and hide ranges are emitted from
   *  disjoint syntax runs. */
  function resolvedHides(): Range<Decoration>[] {
    if (replaceSpans.length === 0) return hides;
    return hides.filter(
      (hide) =>
        !replaceSpans.some(
          (span) => hide.from < span.to && hide.to > span.from,
        ),
    );
  }

  /** Settle the concealments into the decoration set and (being atomic) into
   *  the atomic set. Idempotent: whichever `finish*` runs first flushes, the
   *  other sees `hides` empty. */
  function flushHides(): void {
    if (hides.length === 0) return;
    for (const hide of resolvedHides()) {
      decorations.push(hide);
      inlineRanges.push(hide);
      replaces.push(hide);
    }
    hides.length = 0;
  }

  const collector: DecorationCollector = {
    inlineOnly,
    addLineClass(pos, className) {
      if (pos >= limit) return;
      emit(getLineDeco(className).range(pos, pos), false);
    },
    addMark(from, to, className, attributes) {
      if (from >= to || to > limit) return;
      if (attributes) {
        emit(
          Decoration.mark({ class: className, attributes }).range(from, to),
          false,
        );
      } else {
        emit(getMarkDeco(className).range(from, to), false);
      }
    },
    addHide(from, to) {
      if (from >= to || to > limit) return;
      // No widget: the range is replaced by nothing. Hide ranges are atomic,
      // so arrow keys and clicks step over the concealed run instead of
      // landing inside text that has no geometry.
      rebuildStats.ranges += 1;
      hides.push(hideDeco.range(from, to));
    },
    addReplace(from, to, widget, block = false, atomic = false) {
      if (from >= to || to > limit) return;
      const deco = Decoration.replace({ widget, block });
      const range = deco.range(from, to);
      emit(range, true);
      replaceSpans.push({ from, to });
      if (atomic) replaces.push(range);
    },
    addReplaceUnclamped(from, to, widget, block = false, atomic = false) {
      if (from >= to) return;
      const deco = Decoration.replace({ widget, block });
      const range = deco.range(from, to);
      emit(range, true);
      replaceSpans.push({ from, to });
      if (atomic) replaces.push(range);
    },
    addPoint(pos, widget, block = false) {
      if (pos > limit) return;
      emit(Decoration.widget({ widget, side: 1, block }).range(pos, pos), true);
    },
    addRevealSpan(from, to, reveal) {
      if (from >= to || from >= limit) return;
      revealSpans.push({ from, to, reveal });
    },
  };

  function finish(): DecorationSet {
    flushHides();
    if (decorations.length === 0) return Decoration.none;
    return Decoration.set(decorations, true);
  }

  function finishAtomic(): DecorationSet {
    flushHides();
    if (replaces.length === 0) return Decoration.none;
    return Decoration.set(replaces, true);
  }

  function finishInline(): DecorationSet {
    flushHides();
    if (inlineRanges.length === 0) return Decoration.none;
    return Decoration.set(inlineRanges, true);
  }

  function finishBlock(): DecorationSet {
    if (blockRanges.length === 0) return Decoration.none;
    return Decoration.set(blockRanges, true);
  }

  return {
    collector,
    finish,
    finishAtomic,
    finishInline,
    finishBlock,
    /** Widget-replaced spans emitted so far. The tag scan runs after the walk
     *  and consults this so regex tags stay off text a widget owns. */
    replacedRanges: (): readonly { from: number; to: number }[] => replaceSpans,
    /** Reveal-eligible spans met by the walk (emitted or omitted). */
    revealSpans: (): readonly RevealSpan[] => revealSpans,
  };
}
