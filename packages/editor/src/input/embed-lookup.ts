/**
 * Which embed widget stands where.
 *
 * One lookup over the live-preview decoration set (never a second decoration
 * source), shared by the keyboard layer and by the selection highlight so the
 * two can never disagree about which embed is selected.
 *
 * The decoration set is the authority for positions: ordinary edits map it,
 * but the widget instances it carries are not rewritten by mapping. Every
 * lookup therefore binds the widget to the decoration range it was found at
 * instead of trusting the widget's own pre-edit `from`/`to`.
 */
import type { EditorState } from "@codemirror/state";
import { livePreviewField } from "../preview/live-preview";
import { isEmbedInteraction, type EmbedWidget } from "./embed-contract";

/**
 * A widget view bound to the decoration range it currently occupies. Methods
 * read `this.from`/`this.to`, so shadowing them on a prototype-delegating view
 * makes every action (fields, resize, open) use the mapped span without
 * touching the widget instance CodeMirror keeps for reuse.
 *
 * A point decoration carries no span (a beside-source preview is mounted at a
 * line boundary). The kernel remaps that widget's descriptor on every document
 * change, so its own fields are the live source span.
 */
function liveEmbedWidget(
  widget: EmbedWidget,
  from: number,
  to: number,
): EmbedWidget {
  if (from === to) return widget;
  if (widget.from === from && widget.to === to) return widget;
  const live = Object.create(widget) as EmbedWidget;
  Object.defineProperties(live, {
    from: { value: from, enumerable: true, configurable: true },
    to: { value: to, enumerable: true, configurable: true },
  });
  return live;
}

/**
 * The embed replace widget at `pos`, or one whose span starts/ends there.
 * Scans the live-preview decoration set only — the same set the editor renders
 * from, so a found widget is always the one on screen.
 *
 * `edge` disambiguates two embeds that touch (`![[a]]![[b]]`): at the shared
 * boundary both spans meet `pos`, and a direction-blind pick would make one of
 * them unselectable from that side.
 */
export function findEmbedWidget(
  state: EditorState,
  pos: number,
  edge?: "from" | "to",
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
      if (edge && (edge === "from" ? from !== pos : to !== pos)) return;
      const widget = decoration.spec?.widget;
      if (isEmbedInteraction(widget)) found = liveEmbedWidget(widget, from, to);
    },
  );
  return found;
}

/** The embed widget whose live decoration range is exactly `[from, to]`.
 *  Used by the keyboard layer to verify a selection before acting on it. */
export function embedWidgetAtSpan(
  state: EditorState,
  from: number,
  to: number,
): EmbedWidget | null {
  const build = state.field(livePreviewField, false);
  if (!build || from < 0 || from >= to || to > state.doc.length) return null;

  let found: EmbedWidget | null = null;
  build.decorations.between(from, to, (decoFrom, decoTo, decoration) => {
    if (decoFrom !== from || decoTo !== to) return;
    const widget = decoration.spec?.widget;
    if (!isEmbedInteraction(widget)) return;
    found = liveEmbedWidget(widget, decoFrom, decoTo);
    return false;
  });
  return found;
}
