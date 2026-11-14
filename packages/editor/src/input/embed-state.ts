import { StateEffect, StateField, type EditorState } from "@codemirror/state";

export interface EmbedRawRange {
  from: number;
  to: number;
  /** Height the rendered embed occupied when the source was revealed. The
   *  decoration pass reserves it with a spacer so revealing raw does not shift
   *  the page (Obsidian's `reservedHeight`). Absent = nothing to reserve. */
  reservedHeight?: number;
  /** One text row at reveal time; a whole-line embed's gap is
   *  `reservedHeight - textRowHeight` because the raw line still draws. */
  textRowHeight?: number;
}

/** State effect to set or clear an embed in raw mode. */
export const setEmbedRawMode = StateEffect.define<EmbedRawRange | null>();

/**
 * StateField tracking which embed block (if any) is currently forced into raw
 * Markdown mode. Automatically clears when the cursor moves outside the embed.
 */
export const embedRawModeField = StateField.define<EmbedRawRange | null>({
  create: () => null,

  update(current, tr) {
    // Process explicit effects first
    for (const effect of tr.effects) {
      if (effect.is(setEmbedRawMode)) {
        current = effect.value;
      }
    }

    if (!current) return null;

    // Map positions across document changes. The reserved height is a property
    // of the reveal, not the text: keep it, or the spacer vanishes on the
    // first keystroke and the page collapses mid-edit.
    if (tr.docChanged) {
      const from = tr.changes.mapPos(current.from, -1);
      const to = tr.changes.mapPos(current.to, 1);
      if (from >= to) return null;
      current = { ...current, from, to };
    }

    // Auto-clear when cursor/selection moves completely outside the embed span
    if (tr.selection || tr.docChanged) {
      const head = tr.state.selection.main.head;
      if (head < current.from || head > current.to) {
        return null;
      }
    }

    return current;
  },
});

/** Span of the embed the keyboard layer currently has selected. */
export interface EmbedSelection {
  from: number;
  to: number;
}

/** State effect to select an embed, or clear the selection (`null`). */
export const setEmbedSelection = StateEffect.define<EmbedSelection | null>();

/**
 * StateField tracking the keyboard-selected embed (Obsidian's
 * `selectedImageRange`). The caret never moves into the span; the field only
 * marks it, and every action resolves the live widget from the decoration set
 * before touching the document.
 *
 * Reconciliation mirrors Obsidian: an explicit effect wins, positions map
 * through changes, and any selection that is not a single collapsed caret on
 * one of the span's edges drops the state — so typing, clicking into text or
 * revealing a field all leave the selected state behind.
 */
export const embedSelectionField = StateField.define<EmbedSelection | null>({
  create: () => null,

  update(current, tr) {
    let next = current;
    for (const effect of tr.effects) {
      if (effect.is(setEmbedSelection)) next = effect.value;
    }

    if (!next) return null;

    if (tr.docChanged) {
      const from = tr.changes.mapPos(next.from, -1);
      const to = tr.changes.mapPos(next.to, 1);
      if (from >= to) return null;
      next = { from, to };
    }

    if (tr.selection) {
      const selection = tr.selection;
      const main = selection.main;
      if (
        selection.ranges.length !== 1 ||
        !main.empty ||
        (main.head !== next.from && main.head !== next.to)
      ) {
        return null;
      }
    }

    return next;
  },
});

/** Check if an embed node spanning [from, to] is currently in raw mode. */
export function isEmbedInRawMode(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  const rawRange = state.field(embedRawModeField, false);
  if (!rawRange) return false;
  return Math.max(from, rawRange.from) < Math.min(to, rawRange.to);
}

/** Check if the embed spanning exactly [from, to] is the selected one. */
export function isEmbedSelected(
  state: EditorState,
  from: number,
  to: number,
): boolean {
  const selection = state.field(embedSelectionField, false);
  return !!selection && selection.from === from && selection.to === to;
}
