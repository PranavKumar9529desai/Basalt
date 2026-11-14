/**
 * Which embed widget stands where.
 *
 * One lookup over the live-preview decoration set (never a second decoration
 * source), shared by the keyboard layer and by the selection highlight so the
 * two can never disagree about which embed is selected.
 */
import type { EditorState } from "@codemirror/state";
import { livePreviewField } from "../preview/live-preview";
import { isEmbedInteraction, type EmbedWidget } from "./embed-contract";
import { embedSelectionField } from "./embed-state";

/**
 * The embed replace widget at `pos`, or one whose span starts/ends there.
 * Scans the live-preview decoration set only — the same set the editor renders
 * from, so a found widget is always the one on screen.
 */
export function findEmbedWidget(
  state: EditorState,
  pos: number,
): EmbedWidget | null {
  const build = state.field(livePreviewField, false);
  if (!build) return null;
  const length = state.doc.length;
  if (pos < 0 || pos > length) return null;

  let found: EmbedWidget | null = null;
  build.decorations.between(
    Math.max(0, pos - 1),
    Math.min(length, pos + 1),
    (from, to, decoration) => {
      if (from !== pos && to !== pos) return;
      const widget = decoration.spec?.widget;
      if (isEmbedInteraction(widget)) found = widget;
    },
  );
  return found;
}

/** The selected embed, resolved against the current decorations so a stale
 *  range (or a rebuilt widget) can never act on the wrong span. */
export function selectedEmbed(state: EditorState): EmbedWidget | null {
  const selection = state.field(embedSelectionField, false);
  if (!selection) return null;
  const widget = findEmbedWidget(state, selection.from);
  if (!widget) return null;
  if (widget.from !== selection.from && widget.to !== selection.from) {
    return null;
  }
  return widget;
}
