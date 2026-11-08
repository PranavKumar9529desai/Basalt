/**
 * Find panel presentation state. The replace row's visibility is editor state
 * (not private panel state) so every entry point — Cmd+F, Cmd+H, the chevron,
 * the command palette — drives the same panel through one source of truth.
 */
import { StateEffect, StateField } from "@codemirror/state";

export type FindMode = "find" | "replace";

export const setFindMode = StateEffect.define<FindMode>();

export const findModeField = StateField.define<FindMode>({
  create: () => "find",
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setFindMode)) return effect.value;
    }
    return value;
  },
});
