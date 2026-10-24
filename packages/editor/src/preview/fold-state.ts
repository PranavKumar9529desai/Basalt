/**
 * Fold-state serialization for per-tab persistence.
 *
 * Obsidian saves folded ranges per file as line numbers plus a document line
 * count, and discards them when the line count no longer matches. We do the
 * same in memory: folds belong to the open tab, not to the markdown file.
 */
import type { EditorState, StateEffect } from "@codemirror/state";
import { foldEffect, foldedRanges } from "@codemirror/language";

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
 *  the document changed shape since capture (Obsidian's rule). */
export function foldEffectsFor(
  state: EditorState,
  info: FoldInfo,
): StateEffect<unknown>[] {
  if (state.doc.lines !== info.lines) return [];
  const effects: StateEffect<unknown>[] = [];
  for (const fold of info.folds) {
    if (fold.from < 1 || fold.to > info.lines) continue;
    effects.push(
      foldEffect.of({
        from: state.doc.line(fold.from).from,
        to: state.doc.line(fold.to).to,
      }),
    );
  }
  return effects;
}
