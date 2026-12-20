import { StateEffect, StateField } from "@codemirror/state";

/** How the current completion option was accepted. Enter commits and closes;
 *  Tab advances stages; `|` opens the alias; `#`/`^` enter the subpath. */
export type AcceptTrigger = "tab" | "pipe" | "hash" | "block";

export const setAcceptTrigger = StateEffect.define<AcceptTrigger | null>();

export const acceptTriggerField = StateField.define<AcceptTrigger | null>({
  create: () => null,
  update(value, tr) {
    let next = value;
    for (const effect of tr.effects) {
      if (effect.is(setAcceptTrigger)) next = effect.value;
    }
    return next;
  },
});

export interface WikilinkContinuation {
  readonly target: string;
}

export const beginWikilinkContinuation =
  StateEffect.define<WikilinkContinuation>();
export const clearWikilinkContinuation = StateEffect.define<null>();

/** A link just accepted with Tab: the picker reopens in a continuation state
 *  for this target until the next edit or caret move. */
export const wikilinkContinuationField =
  StateField.define<WikilinkContinuation | null>({
    create: () => null,
    update(value, tr) {
      let next = value;
      let explicit = false;
      for (const effect of tr.effects) {
        if (effect.is(beginWikilinkContinuation)) {
          next = effect.value;
          explicit = true;
        } else if (effect.is(clearWikilinkContinuation)) {
          next = null;
          explicit = true;
        }
      }
      if (!explicit && (tr.docChanged || tr.selection)) return null;
      return next;
    },
  });

export const suggestionStateExtensions = [
  acceptTriggerField,
  wikilinkContinuationField,
];
