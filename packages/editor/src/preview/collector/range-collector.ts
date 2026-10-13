/**
 * Live Preview — the range-collector factory the walk writes into.
 */
import type { Range } from "@codemirror/state";
import { Decoration, type DecorationSet } from "@codemirror/view";
import type { DecorationCollector } from "../types";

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

export function makeCollector() {
  const widgets: Range<Decoration>[] = [];
  // Multi-line block-widget replaces (HTML, frontmatter) are re-exposed as
  // atomic ranges so arrow motion skips a collapsed span in one step. Single-
  // line widgets (HR, callout/code headers) stay non-atomic so the caret can
  // still land on them to reveal + edit.
  const replaces: Range<Decoration>[] = [];

  const collector: DecorationCollector = {
    addLineClass(pos, className) {
      widgets.push(getLineDeco(className).range(pos, pos));
    },
    addMark(from, to, className) {
      if (from >= to) return;
      widgets.push(getMarkDeco(className).range(from, to));
    },
    addReplace(from, to, widget, block = false, atomic = false) {
      if (from >= to) return;
      const deco = Decoration.replace({ widget, block });
      const range = deco.range(from, to);
      widgets.push(range);
      if (atomic) replaces.push(range);
    },
    addPoint(pos, widget) {
      widgets.push(Decoration.widget({ widget, side: 1 }).range(pos, pos));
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
