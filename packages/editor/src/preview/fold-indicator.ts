import {
  EditorState,
  RangeSetBuilder,
  type StateEffect,
} from "@codemirror/state";
import {
  EditorView,
  ViewPlugin,
  WidgetType,
  Decoration,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";
import {
  foldEffect,
  foldable,
  foldedRanges,
  language,
  unfoldEffect,
} from "@codemirror/language";
import {
  collectFoldTargets,
  foldOwnedFacet,
  foldProviderFacet,
  foldsExtension,
  isFoldOwned,
} from "./folds";

/**
 * Obsidian-style inline fold indicator.
 *
 * One zero-width chevron per *visible* foldable line, placed at the first
 * non-whitespace character. The icon is absolutely positioned into the
 * line's left margin, so it consumes no text width. Clicking toggles the
 * fold through CM's normal `foldEffect` / `unfoldEffect`.
 *
 * This is deliberately a ViewPlugin (not a StateField): widgets are
 * zero-width and never block decorations, so CM allows plugin-provided
 * decorations here. The shared fold state stays in `@codemirror/language`.
 */
class FoldIndicator extends WidgetType {
  constructor(readonly folded: boolean) {
    super();
  }

  eq(other: FoldIndicator): boolean {
    return other.folded === this.folded;
  }

  toDOM(view: EditorView): HTMLElement {
    const el = document.createElement("span");
    el.className = this.folded
      ? "cm-fold-indicator is-collapsed"
      : "cm-fold-indicator";
    el.setAttribute("aria-hidden", "true");

    const icon = document.createElement("span");
    icon.className = "collapse-indicator";
    icon.textContent = "›";
    el.appendChild(icon);

    el.addEventListener("mousedown", (event) => event.preventDefault());
    el.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const pos = view.posAtDOM(el);
      const line = view.state.doc.lineAt(pos);
      const folded = firstFoldedRange(view.state, line.from, line.to);
      if (folded) {
        view.dispatch({ effects: unfoldEffect.of(folded) });
        return;
      }
      const range = foldable(view.state, line.from, line.to);
      if (range) view.dispatch({ effects: foldEffect.of(range) });
    });
    return el;
  }
}

const openIndicatorDecoration: Decoration =
  Decoration.widget({ widget: new FoldIndicator(false), side: -1 });
const foldedIndicatorDecoration: Decoration = Decoration.widget({
  widget: new FoldIndicator(true),
  side: -1,
});

function firstFoldedRange(
  state: EditorState,
  from: number,
  to: number,
): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null;
  foldedRanges(state).between(from, to, (start, end) => {
    if (!found || start < found.from) found = { from: start, to: end };
  });
  return found;
}

function buildIndicators(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const state = view.state;
  const seen = new Set<number>();
  const targets = collectFoldTargets(
    state,
    view.viewport.from,
    view.viewport.to,
  );
  const targetByLine = new Map<number, { from: number; to: number }>();
  for (const target of targets) {
    const lineFrom = state.doc.lineAt(target.from).from;
    if (!targetByLine.has(lineFrom)) targetByLine.set(lineFrom, target);
  }

  for (const block of view.viewportLineBlocks) {
    const line = state.doc.lineAt(block.from);
    if (seen.has(line.from)) continue;
    seen.add(line.from);

    // An owned line's fold control belongs to its widget (the callout `±`),
    // even when the line is already folded by another path.
    if (isFoldOwned(state, line.from, line.to)) continue;

    const foldedRange = firstFoldedRange(state, line.from, line.to);
    const range = foldedRange ?? targetByLine.get(line.from) ?? null;
    if (!range) continue;

    const indent = /^\s*/.exec(line.text)?.[0].length ?? 0;
    const pos = Math.min(line.from + indent, line.to);
    builder.add(
      pos,
      pos,
      foldedRange ? foldedIndicatorDecoration : openIndicatorDecoration,
    );
  }
  return builder.finish();
}

const foldIndicatorPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildIndicators(view);
    }

    update(update: ViewUpdate) {
      if (update.view.composing) {
        this.decorations = this.decorations.map(update.changes);
        return;
      }
      if (
        update.docChanged ||
        update.viewportChanged ||
        update.startState.facet(language) !== update.state.facet(language) ||
        update.startState.facet(foldProviderFacet) !==
          update.state.facet(foldProviderFacet) ||
        update.startState.facet(foldOwnedFacet) !==
          update.state.facet(foldOwnedFacet) ||
        foldedRanges(update.startState) !== foldedRanges(update.state)
      ) {
        this.decorations = buildIndicators(update.view);
      }
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
  },
);

/** Unfold any folded range the user edits into, before the change lands. */
const unfoldEditedRanges = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged) return tr;
  const mapped = foldedRanges(tr.startState).map(tr.changes);
  if (mapped.size === 0) return tr;

  const effects: StateEffect<unknown>[] = [];
  const seen = new Set<string>();
  tr.changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    mapped.between(fromB, toB, (from, to) => {
      const key = `${from}:${to}`;
      if (seen.has(key)) return;
      seen.add(key);
      effects.push(unfoldEffect.of({ from, to }));
    });
  });
  return effects.length > 0
    ? [tr, { effects, sequential: true }]
    : tr;
});

/** Fold chrome + safety. Add next to `codeFolding()` in shared extensions so
 *  both edit and reading modes get the same fold affordances. */
export const foldIndicatorExtension = [
  foldsExtension,
  foldIndicatorPlugin,
  EditorView.atomicRanges.of((view) => foldedRanges(view.state)),
  unfoldEditedRanges,
];
