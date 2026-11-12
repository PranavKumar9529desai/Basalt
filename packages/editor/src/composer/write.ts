import { ChangeSet, type ChangeSpec, type StateEffect } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

export interface ComposerChange {
  from: number;
  to: number;
  insert: string;
  /**
   * Text the range must currently contain. Verified against the live doc in
   * the same synchronous task as the dispatch, so a stale async completion can
   * never overwrite text the user typed in the meantime.
   */
  expect?: string;
}

export type ComposerPostfix = "close-brackets" | "space" | "none";

/** `anchor` is a position in the post-change document. `"keep-caret"` maps the
 *  caret as it is now through the changes: text inserted exactly at the caret
 *  moves it after that text, while a caret earlier on the line (where the user
 *  is typing the description) stays put. */
export type ComposerSelection =
  | { anchor: number }
  | "after-last"
  | "keep-caret";

export interface ComposerWriteSpec {
  changes: readonly ComposerChange[];
  selection: ComposerSelection;
  /** Resolved against the doc as it is now, not as it was when the write was
   * scheduled. */
  postfix?: ComposerPostfix;
  /** Transaction annotation, e.g. `"input.complete"`. */
  userEvent?: string;
  /** State effects dispatched with the same transaction, so a flow that ends
   *  on this write closes atomically (one undo step, no second dispatch). */
  effects?: readonly StateEffect<unknown>[];
}

/** No space before these: `space` would produce `tag ,` / `tag .` / … */
const CLINGING_PUNCTUATION = /[\s,.;)]/;

/**
 * Apply a composer write as a single transaction: one dispatch, one undo step,
 * with postfixes (closing brackets / trailing space) resolved against the
 * current doc so repeated invocations do not duplicate them.
 */
export function applyWrite(view: EditorView, spec: ComposerWriteSpec): boolean {
  const { doc } = view.state;
  const changes = [...spec.changes].sort((a, b) => a.from - b.from);
  if (changes.length === 0) return false;
  for (let i = 1; i < changes.length; i++) {
    if (changes[i].from < changes[i - 1].to) return false;
  }

  for (const change of changes) {
    if (change.from < 0 || change.to > doc.length || change.from > change.to)
      return false;
    if (
      change.expect !== undefined &&
      doc.sliceString(change.from, change.to) !== change.expect
    )
      return false;
  }

  let delta = 0;
  let afterLast = 0;
  let lastTo = 0;
  for (const change of changes) {
    afterLast = change.from + delta + change.insert.length;
    delta += change.insert.length - (change.to - change.from);
    lastTo = change.to;
  }

  let postfix = "";
  let skip = 0;
  if (spec.postfix === "close-brackets") {
    if (doc.sliceString(lastTo, lastTo + 2) === "]]") skip = 2;
    else postfix = "]]";
  } else if (spec.postfix === "space") {
    // End of doc has no following char, so a space is still required.
    const next = lastTo < doc.length ? doc.sliceString(lastTo, lastTo + 1) : "";
    if (!(next && CLINGING_PUNCTUATION.test(next))) postfix = " ";
  }

  const transactionChanges: ChangeSpec[] = changes.map(
    ({ from, to, insert }) => ({ from, to, insert }),
  );
  if (postfix) {
    // Positions are pre-transaction coordinates, so reuse `lastTo`.
    transactionChanges.push({ from: lastTo, to: lastTo, insert: postfix });
  }

  const anchor =
    spec.selection === "after-last"
      ? afterLast + postfix.length + skip
      : spec.selection === "keep-caret"
        ? ChangeSet.of(transactionChanges, doc.length).mapPos(
            view.state.selection.main.head,
            1,
          )
        : spec.selection.anchor;

  view.dispatch({
    changes: transactionChanges,
    selection: { anchor },
    ...(spec.effects ? { effects: spec.effects } : {}),
    ...(spec.userEvent ? { userEvent: spec.userEvent } : {}),
  });
  return true;
}
