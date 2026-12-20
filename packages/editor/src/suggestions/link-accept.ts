import { startCompletion } from "@codemirror/autocomplete";
import type { EditorView } from "@codemirror/view";
import type { StateEffect } from "@codemirror/state";
import type { WikilinkContext } from "./link-context";
import {
  acceptTriggerField,
  beginWikilinkContinuation,
  clearWikilinkContinuation,
  setAcceptTrigger,
  wikilinkContinuationField,
} from "./state";
import { applyWrite } from "../write";

/** Which part of `[[target#subpath|alias]]` a picker row writes. */
export type LinkStage = "target" | "subpath" | "alias";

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

interface StageAcceptance {
  /** Text that replaces the stage range. */
  readonly insert: string;
  /** Caret stays before `]]` instead of closing after it. */
  readonly keepInside: boolean;
  /** Reopen the picker in continuation state for this target. */
  readonly continuation: string | null;
  /** Reopen the picker at the same caret (entered a `#`/`^` stage). */
  readonly reopen: boolean;
}

/**
 * How a row's stage range is written, decided by the key that accepted it:
 * Enter closes, Tab advances, `|` opens the alias, `#`/`^` enter the subpath.
 */
function stageAcceptance(
  view: EditorView,
  link: WikilinkContext,
  stage: LinkStage,
  text: string,
): StageAcceptance {
  const trigger = view.state.field(acceptTriggerField, false);
  const hasAlias = link.alias !== null;
  if (trigger === "pipe") {
    // A pipe belongs after the subpath: append it when the stage range ends at
    // the target (no subpath yet) or is itself the subpath. An existing alias
    // already owns the pipe.
    const pipeLands =
      stage === "subpath" || (stage === "target" && link.subpath === null);
    return {
      insert: !hasAlias && pipeLands ? `${text}|` : text,
      keepInside: true,
      continuation: null,
      reopen: false,
    };
  }
  if (trigger === "tab") {
    if (stage === "target")
      return {
        insert: text,
        keepInside: true,
        continuation: text,
        reopen: false,
      };
    if (stage === "subpath")
      return {
        insert: hasAlias ? text : `${text}|`,
        keepInside: true,
        continuation: null,
        reopen: false,
      };
    return {
      insert: text,
      keepInside: true,
      continuation: null,
      reopen: false,
    };
  }
  if (trigger === "hash" || trigger === "block") {
    return {
      insert: `${text}${trigger === "block" ? "#^" : "#"}`,
      keepInside: true,
      continuation: null,
      reopen: true,
    };
  }
  return {
    insert: text,
    keepInside: false,
    continuation: null,
    reopen: false,
  };
}

/**
 * Accept one picker row through the shared acceptance helper: one write, one
 * undo step, and the key that accepted it decides caret and stage advance.
 */
export function acceptLinkRow(
  view: EditorView,
  link: WikilinkContext,
  from: number,
  to: number,
  stage: LinkStage,
  text: string,
): boolean {
  const acceptance = stageAcceptance(view, link, stage, text);
  const effects: StateEffect<unknown>[] = [setAcceptTrigger.of(null)];
  if (acceptance.continuation) {
    effects.push(
      beginWikilinkContinuation.of({ target: acceptance.continuation }),
    );
  } else {
    effects.push(clearWikilinkContinuation.of(null));
  }
  const applied = applyLinkAcceptance(
    view,
    link,
    from,
    to,
    acceptance.insert,
    effects,
    acceptance.keepInside,
  );
  if (applied && (acceptance.reopen || acceptance.continuation)) {
    queueMicrotask(() => {
      if (view.state.readOnly) return;
      if (
        acceptance.continuation &&
        !view.state.field(wikilinkContinuationField, false)
      )
        return;
      startCompletion(view);
    });
  }
  return applied;
}
