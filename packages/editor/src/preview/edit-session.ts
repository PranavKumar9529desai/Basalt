import { StateEffect, StateField, type EditorState } from "@codemirror/state";
import { renderModeFacet } from "./render-mode";

export type EditSessionKind =
  | "image"
  | "table"
  | "note-embed"
  | "drawing"
  | "media"
  | "math"
  | "block";

export interface EditSession {
  readonly from: number;
  readonly to: number;
  readonly kind: EditSessionKind;
  /** Pre-edit rendered height in px for `"image"` sessions (prevents page bounce). */
  readonly reservedHeight?: number | null;
  /** Line height of the raw token row in px for standalone `"image"` sessions. */
  readonly textRowHeight?: number;
}

/** Set or clear the editor's active explicit raw-source edit session. */
export const setEditSession = StateEffect.define<EditSession | null>();

/**
 * StateField tracking explicit raw-source editing for replaced block widgets
 * and embeds.
 */
export const editSessionField = StateField.define<EditSession | null>({
  create: () => null,

  update(current, tr) {
    let explicit = false;
    for (const effect of tr.effects) {
      if (effect.is(setEditSession)) {
        current = effect.value;
        explicit = true;
      }
    }

    if (tr.state.facet(renderModeFacet) !== "live") return null;
    if (!current) return null;

    if (tr.docChanged && !explicit) {
      // Tables expand at their boundaries; delimited embeds stay tight.
      const from = tr.changes.mapPos(
        current.from,
        current.kind === "table" ? -1 : 1,
      );
      const to = tr.changes.mapPos(
        current.to,
        current.kind === "table" ? 1 : -1,
      );
      if (from >= to) return null;
      current = { ...current, from, to };
    }

    if (!explicit && (tr.selection || tr.docChanged)) {
      const main = tr.state.selection.main;
      if (main.from < current.from || main.to > current.to) {
        return null;
      }
    }

    return current;
  },
});

/** Half-open overlap check for abutting spans (`![[a]]![[b]]`). */
export function editSessionOverlaps(
  session: EditSession | null | undefined,
  from: number,
  to: number,
): boolean {
  if (!session) return false;
  return Math.max(from, session.from) < Math.min(to, session.to);
}

/** Check whether a construct spanning `[from, to]` owns an active edit session. */
export function isInEditSession(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  return editSessionOverlaps(state.field(editSessionField, false), from, to);
}
