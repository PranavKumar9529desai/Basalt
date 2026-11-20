import {
  EditorState,
  RangeSetBuilder,
  Transaction,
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
import { foldedRanges, language, unfoldEffect } from "@codemirror/language";
import {
  collectFoldTargets,
  foldOwnedFacet,
  foldProviderFacet,
  foldSettingsFacet,
  foldsExtension,
  isFoldOwned,
  toggleFoldAtLine,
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
function createChevronIcon(): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "10");
  svg.setAttribute("height", "10");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "svg-icon right-triangle");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "4");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M3 8L12 17L21 8");
  svg.appendChild(path);
  return svg;
}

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
    icon.className = this.folded
      ? "collapse-indicator collapse-icon is-collapsed"
      : "collapse-indicator collapse-icon";
    icon.appendChild(createChevronIcon());
    el.appendChild(icon);

    el.addEventListener("mousedown", (event) => event.preventDefault());
    el.addEventListener("click", (event) => {
      event.preventDefault();
      const pos = view.posAtDOM(el);
      const line = view.state.doc.lineAt(pos);
      toggleFoldAtLine(view, line.from, line.to);
    });
    return el;
  }
}

const openIndicatorDecoration: Decoration = Decoration.widget({
  widget: new FoldIndicator(false),
  side: -1,
});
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
  const state = view.state;
  const foldSettings = state.facet(foldSettingsFacet);
  if (!foldSettings.foldHeading && !foldSettings.foldIndent) {
    return Decoration.none;
  }
  const builder = new RangeSetBuilder<Decoration>();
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
    wasComposing = false;

    constructor(view: EditorView) {
      this.decorations = buildIndicators(view);
    }

    update(update: ViewUpdate) {
      if (update.view.composing) {
        this.decorations = this.decorations.map(update.changes);
        this.wasComposing = true;
        return;
      }
      if (
        this.wasComposing ||
        update.docChanged ||
        update.viewportChanged ||
        update.startState.facet(language) !== update.state.facet(language) ||
        update.startState.facet(foldProviderFacet) !==
          update.state.facet(foldProviderFacet) ||
        update.startState.facet(foldOwnedFacet) !==
          update.state.facet(foldOwnedFacet) ||
        update.startState.facet(foldSettingsFacet) !==
          update.state.facet(foldSettingsFacet) ||
        foldedRanges(update.startState) !== foldedRanges(update.state)
      ) {
        this.wasComposing = false;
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
  // `set` replaces the document wholesale (file reload / external reconcile);
  // preserving folds there would hide content the user did not fold in this
  // state. Obsidian exempts the same annotation.
  if (!tr.docChanged || tr.annotation(Transaction.userEvent) === "set") {
    return tr;
  }
  const mapped = foldedRanges(tr.startState).map(tr.changes);
  if (mapped.size === 0) return tr;

  const effects: StateEffect<unknown>[] = [];
  // Obsidian's fold filter probes `[fromA, fromB]`, not the removed source
  // span: a change that merely ends at a fold boundary keeps the fold.
  tr.changes.iterChangedRanges((fromA, _toA, fromB) => {
    mapped.between(fromA, fromB, (from, to) => {
      effects.push(unfoldEffect.of({ from, to }));
    });
  });
  return effects.length > 0 ? [tr, { effects, sequential: true }] : tr;
});

/** Fold chrome + safety. Add next to `codeFolding()` in shared extensions so
 *  both edit and reading modes get the same fold affordances. */
export const foldIndicatorExtension = [
  foldsExtension,
  foldIndicatorPlugin,
  EditorView.atomicRanges.of((view) => foldedRanges(view.state)),
  unfoldEditedRanges,
];
