/**
 * Live Preview — the range-collector factory the walk writes into.
 */
import type { Range } from "@codemirror/state";
import { Decoration, type DecorationSet } from "@codemirror/view";
import type { DecorationCollector } from "../types";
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

/**
 * @param limit When the parse tree is partial, ranges at or past this offset
 *   may belong to a truncated construct (an unclosed fence, half a table) —
 *   drop them here so the walk can still decorate everything before it. The
 *   idle scheduler re-walks as the tree grows, so coverage converges.
 */
export function makeCollector(limit = Number.POSITIVE_INFINITY) {
  const widgets: Range<Decoration>[] = [];
  // Multi-line block-widget replaces (HTML, frontmatter) are re-exposed as
  // atomic ranges so arrow motion skips a collapsed span in one step. Single-
  // line widgets (HR, callout/code headers) stay non-atomic so the caret can
  // still land on them to reveal + edit.
  const replaces: Range<Decoration>[] = [];

  /** Every emitted range is counted: the walk's output volume is the number
   *  CM then compares against last frame. Widget-bearing ranges are counted
   *  separately so "walk built widgets" and "DOM was rebuilt" stay distinct. */
  function emit(range: Range<Decoration>, widget: boolean): void {
    widgets.push(range);
    rebuildStats.ranges += 1;
    if (widget) rebuildStats.widgetRanges += 1;
  }

  const collector: DecorationCollector = {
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
    addReplace(from, to, widget, block = false, atomic = false) {
      if (from >= to || to > limit) return;
      const deco = Decoration.replace({ widget, block });
      const range = deco.range(from, to);
      emit(range, true);
      if (atomic) replaces.push(range);
    },
    addReplaceUnclamped(from, to, widget, block = false, atomic = false) {
      if (from >= to) return;
      const deco = Decoration.replace({ widget, block });
      const range = deco.range(from, to);
      emit(range, true);
      if (atomic) replaces.push(range);
    },
    addPoint(pos, widget, block = false) {
      if (pos > limit) return;
      emit(Decoration.widget({ widget, side: 1, block }).range(pos, pos), true);
    },
  };

  function finish(): DecorationSet {
    if (widgets.length === 0) return Decoration.none;
    return Decoration.set(widgets, true);
  }

  function finishAtomic(): DecorationSet {
    if (replaces.length === 0) return Decoration.none;
    return Decoration.set(replaces, true);
  }

  return { collector, finish, finishAtomic };
}
