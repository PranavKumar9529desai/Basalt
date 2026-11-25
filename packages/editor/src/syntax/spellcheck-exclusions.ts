import { syntaxTree } from "@codemirror/language";
import { type EditorState, RangeSetBuilder } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from "@codemirror/view";
import { findTagRangesInLine } from "../preview/inline-marks";
import { isSpellcheckExcludedNode } from "./registry";

interface ExcludedRange {
  from: number;
  to: number;
  nodeType: string;
}

const decorationCache = new Map<string, Decoration>();

function getSpellcheckFalseDecoration(nodeType: string): Decoration {
  let deco = decorationCache.get(nodeType);
  if (!deco) {
    deco = Decoration.mark({ attributes: { spellcheck: "false" } });
    decorationCache.set(nodeType, deco);
  }
  return deco;
}

function isExcludedInTreeAt(state: EditorState, pos: number): boolean {
  const tree = syntaxTree(state);
  for (const side of [0, -1] as const) {
    if (side === -1 && pos === 0) continue;
    let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(
      pos,
      side,
    );
    while (node) {
      if (isSpellcheckExcludedNode(node.name)) return true;
      node = node.parent;
    }
  }
  return false;
}

/**
 * True when `pos` falls inside a syntax node or `#tag` whose policy sets
 * `spellcheck: false`. Shared by the decoration plugin and context menu.
 */
export function isPositionSpellcheckExcluded(
  state: EditorState,
  pos: number,
): boolean {
  if (isExcludedInTreeAt(state, pos)) return true;
  const line = state.doc.lineAt(pos);
  for (const tag of findTagRangesInLine(line.from, line.text)) {
    if (pos >= tag.from && pos <= tag.to) return true;
  }
  return false;
}

/**
 * Collect and build `spellcheck="false"` decorations across the editor's
 * visible ranges for all excluded syntax nodes and `#tags`.
 */
export function buildSpellcheckExclusionDecorations(
  view: EditorView,
): DecorationSet {
  const { state } = view;
  const tree = syntaxTree(state);
  const ranges: ExcludedRange[] = [];

  for (const { from, to } of view.visibleRanges) {
    tree.iterate({
      from,
      to,
      enter(node) {
        if (isSpellcheckExcludedNode(node.name)) {
          if (node.from < node.to) {
            ranges.push({
              from: node.from,
              to: node.to,
              nodeType: node.name,
            });
          }
          return false;
        }
        return undefined;
      },
    });

    const seenLines = new Set<number>();
    for (let pos = from; pos <= to; ) {
      const line = state.doc.lineAt(pos);
      if (!seenLines.has(line.number)) {
        seenLines.add(line.number);
        for (const tag of findTagRangesInLine(line.from, line.text)) {
          if (!isExcludedInTreeAt(state, tag.from)) {
            ranges.push({ from: tag.from, to: tag.to, nodeType: "Tag" });
          }
        }
      }
      if (line.to >= to) break;
      pos = line.to + 1;
    }
  }

  ranges.sort((a, b) => a.from - b.from || a.to - b.to);

  const builder = new RangeSetBuilder<Decoration>();
  let lastTo = -1;
  for (const range of ranges) {
    if (range.from < lastTo) {
      if (range.to <= lastTo) continue;
      builder.add(
        lastTo,
        range.to,
        getSpellcheckFalseDecoration(range.nodeType),
      );
      lastTo = range.to;
    } else {
      builder.add(
        range.from,
        range.to,
        getSpellcheckFalseDecoration(range.nodeType),
      );
      lastTo = range.to;
    }
  }

  return builder.finish();
}

export const spellcheckExclusionsPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildSpellcheckExclusionDecorations(view);
    }

    update(update: ViewUpdate) {
      if (
        update.docChanged ||
        update.viewportChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state)
      ) {
        this.decorations = buildSpellcheckExclusionDecorations(update.view);
      }
    }
  },
  {
    decorations: (value) => value.decorations,
  },
);
