/**
 * Keyboard interaction for rendered embeds — Obsidian's image-selection model
 * (app 1.14.4, `entry.js:185885-185967`; manager `entry.js:107110-107520`),
 * rebuilt on Basalt's single live-preview decoration source.
 *
 * A rendered embed is an atomic replace, so the caret can only sit on its
 * edges. From an edge the user selects the embed; while selected, the bound
 * keys edit its source segments, resize it, open it, or delete it. Nothing
 * here runs without a selection: every handler returns `false` first, so
 * typing, Tab-indent, arrow motion and Enter-newline are untouched.
 *
 * Scope: registered in the edit-mode `input` group only. Reading mode has no
 * source to edit, and its widgets live in the reading-mode plugin (never in
 * `livePreviewField`), so `findEmbedWidget` finds nothing there anyway.
 */
import {
  EditorSelection,
  Prec,
  type Extension,
} from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import {
  EMBED_SELECTED_CLASS,
  type EmbedFieldId,
  type EmbedWidget,
} from "./embed-contract";
import { embedFieldInsertPos, embedFieldRanges } from "./embed-utils";
import {
  embedRawModeField,
  embedSelectionField,
  setEmbedRawMode,
  setEmbedSelection,
  type EmbedRawRange,
} from "./embed-state";
import { measureEmbedReserve, EMBED_RAW_SPACER_THEME } from "./embed-raw-spacer";
import { findEmbedWidget, selectedEmbed } from "./embed-lookup";
import {
  embedSelectionHighlight,
  EMBED_SELECTION_THEME,
} from "./embed-selection-highlight";

/** ArrowRight selects the embed at the caret's start edge and exits a
 *  selected one to its end edge; ArrowLeft mirrors. Never moves the caret
 *  into the span. */
function enterOrExit(view: EditorView, forward: boolean): boolean {
  const state = view.state;
  // Raw field editing owns the arrows: the caret must move normally through
  // the revealed source.
  if (state.field(embedRawModeField, false)) return false;

  const selection = state.selection;
  const main = selection.main;
  if (selection.ranges.length !== 1 || !main.empty) return false;

  const selected = selectedEmbed(state);
  if (selected) {
    view.dispatch({
      selection: EditorSelection.cursor(forward ? selected.to : selected.from),
      effects: setEmbedSelection.of(null),
    });
    return true;
  }

  const widget = findEmbedWidget(state, main.head, forward ? "from" : "to");
  if (!widget) return false;
  if ((forward ? widget.from : widget.to) !== main.head) return false;
  view.dispatch({
    effects: setEmbedSelection.of({ from: widget.from, to: widget.to }),
  });
  return true;
}

/**
 * Reveal the source and select the first present field of `ids`, or place the
 * caret where that segment would be inserted. The rendered box is measured
 * first so the reveal does not shift the page.
 */
function revealField(
  view: EditorView,
  widget: EmbedWidget,
  ids: EmbedFieldId[],
): boolean {
  const state = view.state;
  if (widget.from >= widget.to) return false;

  const fields = widget.fields(state);
  let target: { anchor: number; head: number } | null = null;
  for (const id of ids) {
    const field = fields.find((candidate) => candidate.id === id);
    if (field) {
      target = { anchor: field.from, head: field.to };
      break;
    }
  }
  if (!target) {
    const text = state.doc.sliceString(widget.from, widget.to);
    const at = embedFieldInsertPos(text, widget.from);
    target = { anchor: at, head: at };
  }

  view.focus();
  view.dispatch({
    effects: setEmbedRawMode.of({
      from: widget.from,
      to: widget.to,
      ...measureEmbedReserve(view, widget.from, widget.to, widget.estimatedHeight),
    }),
    selection: target,
    scrollIntoView: true,
  });
  return true;
}

/** Leave raw editing and put the embed back under selection (Obsidian's
 *  `exitImageEdit`): Escape/Enter never lose the user's place. */
function exitRaw(view: EditorView, raw: EmbedRawRange): void {
  view.dispatch({
    selection: EditorSelection.cursor(raw.from),
    effects: [
      setEmbedRawMode.of(null),
      setEmbedSelection.of({ from: raw.from, to: raw.to }),
    ],
  });
}

/** Enter: edit the URL. While editing, Enter leaves editing. */
function editUrl(view: EditorView): boolean {
  const raw = view.state.field(embedRawModeField, false);
  if (raw) {
    exitRaw(view, raw);
    return true;
  }
  const widget = selectedEmbed(view.state);
  if (!widget) return false;
  return revealField(view, widget, ["url"]);
}

/** Tab: edit the alias/alt, else the size. While editing, Tab cycles the
 *  span's fields in document order (an addition over Obsidian, which cannot
 *  Tab at all once the source is revealed). */
function editAlias(view: EditorView): boolean {
  const state = view.state;
  const raw = state.field(embedRawModeField, false);
  if (raw) {
    const fields = embedFieldRanges(
      state.doc.sliceString(raw.from, raw.to),
      raw.from,
    );
    if (fields.length === 0) return false;
    const head = state.selection.main.head;
    const index = fields.findIndex(
      (field) => head >= field.from && head <= field.to,
    );
    const next =
      index === -1 ? fields[0] : fields[(index + 1) % fields.length];
    view.dispatch({ selection: { anchor: next.from, head: next.to } });
    return true;
  }

  const widget = selectedEmbed(state);
  if (!widget) return false;
  return revealField(view, widget, ["alias", "width"]);
}

/** Escape: leave editing (re-selecting the embed), else clear the selection. */
function exitEmbed(view: EditorView): boolean {
  const state = view.state;
  const raw = state.field(embedRawModeField, false);
  if (raw) {
    exitRaw(view, raw);
    return true;
  }
  if (state.field(embedSelectionField, false)) {
    view.dispatch({ effects: setEmbedSelection.of(null) });
    return true;
  }
  return false;
}

/** Space: the widget's own open surface (lightbox for images). Consumed even
 *  when the surface has none, so a selected embed never gains a stray space. */
function openSelected(view: EditorView): boolean {
  const widget = selectedEmbed(view.state);
  if (!widget) return false;
  widget.open?.(view);
  return true;
}

function deleteSelected(view: EditorView): boolean {
  const widget = selectedEmbed(view.state);
  if (!widget) return false;
  view.dispatch({
    changes: { from: widget.from, to: widget.to },
    effects: setEmbedSelection.of(null),
    userEvent: "delete.selection",
  });
  return true;
}

function resizeSelected(view: EditorView, steps: number): boolean {
  const widget = selectedEmbed(view.state);
  if (!widget) return false;
  widget.resize?.(view, steps);
  return true;
}

function resetSelectedSize(view: EditorView): boolean {
  const widget = selectedEmbed(view.state);
  if (!widget) return false;
  widget.resetSize?.(view);
  return true;
}

/** Copy the exact source span. CM installs no copy handler of its own (the
 *  native one would copy the collapsed caret), so this is the only path. */
function copySelected(
  view: EditorView,
  event: ClipboardEvent,
  cut: boolean,
): boolean {
  const widget = selectedEmbed(view.state);
  if (!widget || !event.clipboardData) return false;
  const text = view.state.doc.sliceString(widget.from, widget.to);
  event.clipboardData.setData("text/plain", text);
  event.preventDefault();
  if (cut) {
    view.dispatch({
      changes: { from: widget.from, to: widget.to },
      effects: setEmbedSelection.of(null),
      userEvent: "delete.cut",
    });
  }
  return true;
}

/** A click anywhere but the selected widget drops the selection; a widget's
 *  own events never reach the editor (widgets ignore them), so without this
 *  the outline would stick to the old embed. */
function clearOnMouseDown(view: EditorView, event: MouseEvent): boolean {
  if (!view.state.field(embedSelectionField, false)) return false;
  const target = event.target as HTMLElement | null;
  if (target?.closest(`.${EMBED_SELECTED_CLASS}`)) return false;
  view.dispatch({ effects: setEmbedSelection.of(null) });
  return false;
}

/** Highest precedence on purpose: `lang-markdown` installs its own
 *  `Prec.high` Enter map (list continuation), and the typing keymaps bind Tab,
 *  Space and the arrow keys. Every handler above declines unless an embed is
 *  selected (or its source is revealed), so the rest of the editor is
 *  unaffected. */
const embedKeymap = Prec.highest(
  keymap.of([
    { key: "ArrowRight", run: (view) => enterOrExit(view, true) },
    { key: "ArrowLeft", run: (view) => enterOrExit(view, false) },
    { key: "Enter", run: editUrl },
    { key: "Tab", run: editAlias },
    { key: "Escape", run: exitEmbed },
    { key: "Space", run: openSelected },
    { key: "Backspace", run: deleteSelected },
    { key: "Delete", run: deleteSelected },
    { key: "+", run: (view) => resizeSelected(view, 1) },
    { key: "=", run: (view) => resizeSelected(view, 1) },
    { key: "-", run: (view) => resizeSelected(view, -1) },
    { key: "0", run: resetSelectedSize },
  ]),
);

/** The editor-root class only changes on selection transitions; the per-widget
 *  class is painted by the widget itself. */
export const embedSelectionExtension: Extension = [
  embedSelectionField,
  embedKeymap,
  EditorView.domEventHandlers({
    copy: (event, view) => copySelected(view, event as ClipboardEvent, false),
    cut: (event, view) => copySelected(view, event as ClipboardEvent, true),
    mousedown: (event, view) => clearOnMouseDown(view, event),
  }),
  embedSelectionHighlight,
  EMBED_SELECTION_THEME,
  EMBED_RAW_SPACER_THEME,
];
