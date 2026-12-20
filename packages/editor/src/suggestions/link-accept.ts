import type { EditorView } from "@codemirror/view";
import type { StateEffect } from "@codemirror/state";
import type { WikilinkContext } from "./link-context";
import {
  acceptTriggerField,
  beginWikilinkContinuation,
  clearWikilinkContinuation,
  setAcceptTrigger,
} from "./state";
import { applyWrite } from "../write";

/** Apply a link edit; an existing closing `]]` is reused so suffix edits
 *  (`|alias`, `#subpath`) stay intact and one write remains one undo step. */
export function applyLinkAcceptance(
  view: EditorView,
  link: WikilinkContext,
  from: number,
  to: number,
  insert: string,
  effects: readonly StateEffect<unknown>[],
  keepInside = false,
): boolean {
  const changes = [{ from, to, insert }];
  if (link.close !== null) {
    const delta = insert.length - (to - from);
    const anchor = keepInside ? from + insert.length : link.close + delta + 2;
    return applyWrite(view, {
      changes,
      selection: { anchor },
      userEvent: "input.complete",
      effects,
    });
  }
  return applyWrite(view, {
    changes,
    selection: keepInside ? { anchor: from + insert.length } : "after-last",
    postfix: "close-brackets",
    userEvent: "input.complete",
    effects,
  });
}

/** Enter commits and closes; Tab on a target starts the continuation picker. */
export function acceptEffects(
  view: EditorView,
  continuesOnTab: boolean,
  target: string,
): { effects: StateEffect<unknown>[]; keepInside: boolean } {
  const trigger = view.state.field(acceptTriggerField, false);
  if (trigger === "tab" && continuesOnTab) {
    return {
      effects: [
        setAcceptTrigger.of(null),
        beginWikilinkContinuation.of({ target }),
      ],
      keepInside: true,
    };
  }
  return {
    effects: [setAcceptTrigger.of(null), clearWikilinkContinuation.of(null)],
    keepInside: false,
  };
}
