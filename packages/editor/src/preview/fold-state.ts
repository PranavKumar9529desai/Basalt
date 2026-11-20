/**
 * Fold-state serialization for per-tab persistence.
 *
 * Obsidian saves folded ranges per file as line numbers plus a document line
 * count, and discards them when the line count no longer matches. Basalt
 * stores the same record in the per-file view-state memento.
 */
import type { EditorState, StateEffect } from "@codemirror/state";
import { foldEffect, foldedRanges } from "@codemirror/language";
import { foldRangeForLine } from "./folds";

export interface FoldInfo {
  /** Total document lines when captured — the validity check on restore. */
  lines: number;
  /** Inclusive 1-based line ranges. */
  folds: { from: number; to: number }[];
}

export function captureFoldInfo(state: EditorState): FoldInfo {
  const folds: { from: number; to: number }[] = [];
  foldedRanges(state).between(0, state.doc.length, (from, to) => {
    folds.push({
      from: state.doc.lineAt(from).number,
      to: state.doc.lineAt(to).number,
    });
  });
  return { lines: state.doc.lines, folds };
}

/** Fold effects for `info` on a document with the same line count; empty when
 *  the document changed shape since capture (Obsidian's rule).
 *
 *  Saved line numbers are not trusted: each fold is re-validated through the
 *  provider-aware fold authority, so a range whose start line stopped being
 *  foldable (a heading that lost its `#`, a collapsed callout that became
 *  plain text) is dropped instead of restoring a phantom fold. A still-valid
 *  fold keeps the current provider's `from`/`to` and is extended to the saved
 *  end, because the saved end may cover content the provider no longer sees. */
export function foldEffectsFor(
  state: EditorState,
  info: FoldInfo,
): StateEffect<unknown>[] {
  if (state.doc.lines !== info.lines) return [];
  const effects: StateEffect<unknown>[] = [];
  for (const fold of info.folds) {
    if (fold.from < 1 || fold.to > info.lines) continue;
    const line = state.doc.line(fold.from);
    const current = foldRangeForLine(state, line.from, line.to);
    if (!current) continue;
    const end = state.doc.line(fold.to).to;
    effects.push(
      foldEffect.of({ from: current.from, to: Math.max(current.to, end) }),
    );
  }
  return effects;
}
