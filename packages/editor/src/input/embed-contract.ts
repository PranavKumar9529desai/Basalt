/**
 * The embed-interaction contract — how a rendered embed widget describes the
 * source it stands for, so the keyboard layer (`embed-selection.ts`) can edit,
 * resize, open and delete it without knowing which widget it is.
 *
 * Kept free of imports from `preview/` and from the widget modules: the kernel
 * and `preview/embeds.ts` both consume it, and a module in between would close
 * a cycle (live-preview → embeds → media).
 */
import type { EditorState } from "@codemirror/state";
import type { EditorView, WidgetType } from "@codemirror/view";
import { WIDGET_SELECTION_CLASS } from "./widget-selection-overlay";

/** One editable source segment of an embed, in absolute document offsets.
 *  `url` is the link target, `alias` the caption/alt or wikilink alias,
 *  `width` the size suffix. Zero-length ranges never appear; a missing field
 *  is absent from `fields()` and the keyboard layer reveals an insertion
 *  point instead (`embedFieldInsertPos`). */
export type EmbedFieldId = "url" | "alias" | "width";

export interface EmbedField {
  id: EmbedFieldId;
  from: number;
  to: number;
}

/**
 * A replace widget that can be selected and acted on from the keyboard.
 *
 * `from`/`to` mirror the decoration range. They are optional here because
 * reading-mode widgets and unit tests construct media widgets without
 * positions; `isEmbedInteraction` requires them, so anything reachable from
 * the live-preview decoration set always has both.
 */
export interface EmbedInteraction {
  readonly from?: number;
  readonly to?: number;
  /** Source segments this widget exposes, in document order. */
  fields(state: EditorState): EmbedField[];
  /** Open the widget's own surface: lightbox for images, the sandboxed
   *  widget view for `.html` cards. Absent = the surface has no open action. */
  open?(view: EditorView): void;
  /** Grow (`steps > 0`) or shrink the embed by `steps` × 25px. Returns
   *  whether the source was rewritten. */
  resize?(view: EditorView, steps: number): boolean;
  /** Drop the size suffix, restoring natural size. */
  resetSize?(view: EditorView): boolean;
}

/** The widget flavour `findEmbedWidget` returns: a positioned, selectable
 *  widget. `WidgetType` carries `estimatedHeight`, which the raw-reveal path
 *  uses to reserve the box before the source is drawn. */
export type EmbedWidget = WidgetType &
  EmbedInteraction & { readonly from: number; readonly to: number };

/** Compatibility name for the unified widget selection overlay class
 *  (`cm-widget-selected`); there is no separate embed outline styling. */
export const EMBED_SELECTED_CLASS = WIDGET_SELECTION_CLASS;

/** Duck-typed rather than `instanceof`: the widgets live in two modules
 *  (media, remote-image) and more may join without this file learning them. */
export function isEmbedInteraction(widget: unknown): widget is EmbedWidget {
  if (!widget || typeof widget !== "object") return false;
  const candidate = widget as Partial<EmbedWidget>;
  return (
    (candidate as { embedSelectable?: boolean }).embedSelectable === true &&
    typeof candidate.from === "number" &&
    typeof candidate.to === "number" &&
    typeof candidate.fields === "function"
  );
}
