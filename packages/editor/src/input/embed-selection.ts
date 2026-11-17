/**
 * Keyboard interaction for rendered embeds — Obsidian's image-selection model
 * (app 1.15, `entry` selection manager), rebuilt on Basalt's single
 * live-preview decoration source.
 *
 * A rendered embed is an atomic replace, so the caret can only sit on its
 * edges. From an edge the user selects the embed; while selected, the bound
 * keys edit its source segments, resize it, open it, or delete it. Entering
 * source editing is a caret move into the span: the block-widget kernel then
 * reveals the raw source and mounts the beside-source preview, so the rendered
 * media stays visible while the source is edited.
 *
 * Scope: registered in the edit-mode `input` group only. Reading mode has no
 * source to edit.
 */
import {
  EditorSelection,
  Prec,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { EMBED_SELECTED_CLASS, type EmbedFieldId } from "./embed-contract";
import {
  embedFieldInsertPos,
  embedFieldRanges,
  embedSpanAt,
} from "./embed-utils";
import { embedSelectionField, setEmbedSelection } from "./embed-state";
import { findEmbedWidget, selectedEmbed } from "./embed-lookup";
import {
  embedSelectionHighlight,
  EMBED_SELECTION_THEME,
} from "./embed-selection-highlight";

/** The embed whose source contains the caret, excluding its edges: at an edge
 *  the embed is the selected unit, not source being edited. */
function editingSpan(
  state: EditorState,
): { from: number; to: number } | null {
  const head = state.selection.main.head;
  const span = embedSpanAt(state, head);
  if (!span) return null;
  return head > span.from && head < span.to ? span : null;
}

/** Move the selection onto the first present field of `ids`, or onto the
 *  insertion point for a segment the syntax does not carry yet. */
function selectField(
  view: EditorView,
  from: number,
  to: number,
  ids: EmbedFieldId[],
): boolean {
  const state = view.state;
  if (from >= to) return false;
  const text = state.doc.sliceString(from, to);
  const fields = embedFieldRanges(text, from);
  let target: { anchor: number; head: number } | null = null;
  for (const id of ids) {
    const field = fields.find((candidate) => candidate.id === id);
    if (field) {
      target = { anchor: field.from, head: field.to };
      break;
    }
  }
  if (!target) {
    const at = embedFieldInsertPos(text, from);
    target = { anchor: at, head: at };
  }
  view.focus();
  view.dispatch({ selection: target, scrollIntoView: true });
  return true;
}

/** ArrowRight selects the embed at the caret's start edge and exits a
 *  selected one to its end edge; ArrowLeft mirrors. Never moves the caret
 *  into the span. */
function enterOrExit(view: EditorView, forward: boolean): boolean {
  const state = view.state;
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

/** Enter: edit the URL. While the source is revealed, Enter leaves editing and
 *  puts the embed back under selection (Obsidian's `exitImageEdit`). */
function editUrl(view: EditorView): boolean {
  const editing = editingSpan(view.state);
  if (editing) {
    view.dispatch({
      selection: EditorSelection.cursor(editing.from),
      effects: setEmbedSelection.of({ from: editing.from, to: editing.to }),
    });
    return true;
  }
  const widget = selectedEmbed(view.state);
  if (!widget) return false;
  return selectField(view, widget.from, widget.to, ["url"]);
}

/** Tab: edit the alias/alt, else the size. While the source is revealed, Tab
 *  cycles the span's fields in document order. */
function editAlias(view: EditorView): boolean {
  const state = view.state;
  const editing = editingSpan(state);
  if (editing) {
    const fields = embedFieldRanges(
      state.doc.sliceString(editing.from, editing.to),
      editing.from,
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
  return selectField(view, widget.from, widget.to, ["alias", "width"]);
}

/** Escape: leave source editing (re-selecting the embed), else clear the
 *  selection. */
function exitEmbed(view: EditorView): boolean {
  const state = view.state;
  const editing = editingSpan(state);
  if (editing) {
    view.dispatch({
      selection: EditorSelection.cursor(editing.from),
      effects: setEmbedSelection.of({ from: editing.from, to: editing.to }),
    });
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
 *  selected (or its source is being edited), so the rest of the editor is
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
 *  class is painted by the highlight plugin. */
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
];

