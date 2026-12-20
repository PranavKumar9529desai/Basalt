/**
 * Keyboard interaction for rendered embeds — Obsidian's image-selection model
 * (app 1.15, `entry` selection manager), rebuilt on Basalt's single
 * live-preview decoration source and CodeMirror's native selection.
 *
 * Selecting an embed sets CodeMirror's selection to its raw Markdown span
 * `[from, to]` (ADR-0142). The universal widget selection overlay paints it,
 * and Backspace/Delete, copy/cut, typing-to-replace, undo and Escape work
 * through the same native selection without a parallel embed-selection state.
 *
 * From an edge the arrow keys select the embed and leave a selected one to its
 * edge. While selected, the bound keys edit its source segments, resize it
 * (`+`/`-`/`0` only for media), open it, or edit fields. Entering source
 * editing is a caret move into the span: the block-widget kernel then reveals
 * the raw source and mounts the beside-source preview.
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
import {
  EditorView,
  ViewPlugin,
  keymap,
  type ViewUpdate,
} from "@codemirror/view";
import type { EmbedFieldId } from "./embed-contract";
import {
  embedFieldInsertPos,
  embedFieldRanges,
  embedSpanAt,
} from "./embed-utils";
import { renderModeFacet } from "../preview/render-mode";
import { embedWidgetAtSpan, findEmbedWidget } from "./embed-lookup";

interface SelectionSpan {
  from: number;
  to: number;
}

/** The single non-empty CodeMirror selection range, if there is one. */
function selectedRange(state: EditorState): SelectionSpan | null {
  if (state.selection.ranges.length !== 1) return null;
  const main = state.selection.main;
  return main.empty ? null : { from: main.from, to: main.to };
}

/** The selectable embed whose exact raw span is the current selection.
 *  Resolved from the decoration set, never from a widget's stored fields: an
 *  edit above the selection maps both the range and the decoration, while the
 *  widget instance may still carry the pre-edit span. */
function selectedWidget(state: EditorState): ReturnType<typeof embedWidgetAtSpan> {
  const range = selectedRange(state);
  if (!range) return null;
  return embedWidgetAtSpan(state, range.from, range.to);
}

/** Only a single selected media embed gets resize shortcuts; remote chips
 *  have no resize surface and multi-block / non-media selections decline. */
function selectedMediaWidget(state: EditorState) {
  const widget = selectedWidget(state);
  if (!widget) return null;
  const descriptor = (
    widget as {
      descriptor?: { specId?: string };
    }
  ).descriptor;
  if (descriptor?.specId !== undefined) {
    return descriptor.specId === "media" ? widget : null;
  }
  return typeof widget.resize === "function" ||
    typeof widget.resetSize === "function"
    ? widget
    : null;
}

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

/** Select the embed's raw Markdown span in CodeMirror. */
function selectEmbedSpan(view: EditorView, span: SelectionSpan): void {
  view.dispatch({
    selection: { anchor: span.from, head: span.to },
  });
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
  const selected = selectedWidget(state);
  if (selected) {
    view.dispatch({
      selection: EditorSelection.cursor(forward ? selected.to : selected.from),
    });
    return true;
  }

  const selection = state.selection;
  const main = selection.main;
  if (selection.ranges.length !== 1 || !main.empty) return false;

  const widget = findEmbedWidget(state, main.head, forward ? "from" : "to");
  if (!widget) return false;
  if ((forward ? widget.from : widget.to) !== main.head) return false;
  view.dispatch({
    selection: forward
      ? { anchor: widget.from, head: widget.to }
      : { anchor: widget.to, head: widget.from },
  });
  return true;
}

/** Enter: edit the URL. While the source is revealed, Enter leaves editing and
 *  puts the embed back under selection (Obsidian's `exitImageEdit`). */
function editUrl(view: EditorView): boolean {
  const editing = editingSpan(view.state);
  if (editing) {
    selectEmbedSpan(view, editing);
    return true;
  }
  const widget = selectedWidget(view.state);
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

  const widget = selectedWidget(state);
  if (!widget) return false;
  return selectField(view, widget.from, widget.to, ["alias", "width"]);
}

/** Escape: leave source editing (re-selecting the embed), else collapse the
 *  selection cleanly to the start of its range. */
function exitEmbed(view: EditorView): boolean {
  const state = view.state;
  if (state.facet(renderModeFacet) !== "live") return false;
  const editing = editingSpan(state);
  if (editing) {
    selectEmbedSpan(view, editing);
    return true;
  }
  const main = state.selection.main;
  if (main.empty) return false;
  view.dispatch({ selection: EditorSelection.cursor(main.from) });
  return true;
}

/** Space: the widget's own open surface (lightbox for images). Consumed even
 *  when the surface has none, so a selected embed never gains a stray space. */
function openSelected(view: EditorView): boolean {
  const widget = selectedWidget(view.state);
  if (!widget) return false;
  widget.open?.(view);
  return true;
}

function resizeSelected(view: EditorView, steps: number): boolean {
  const widget = selectedMediaWidget(view.state);
  if (!widget?.resize) return false;
  widget.resize(view, steps);
  return true;
}

function resetSelectedSize(view: EditorView): boolean {
  const widget = selectedMediaWidget(view.state);
  if (!widget?.resetSize) return false;
  widget.resetSize(view);
  return true;
}

/** Media-specific resize shortcuts only; Backspace/Delete, copy/cut and
 *  typing replacement flow through CodeMirror's native selection handlers. */
const embedKeymap = Prec.highest(
  keymap.of([
    { key: "ArrowRight", run: (view) => enterOrExit(view, true) },
    { key: "ArrowLeft", run: (view) => enterOrExit(view, false) },
    { key: "Enter", run: editUrl },
    { key: "Tab", run: editAlias },
    { key: "Escape", run: exitEmbed },
    { key: "Space", run: openSelected },
    { key: "+", run: (view) => resizeSelected(view, 1) },
    { key: "=", run: (view) => resizeSelected(view, 1) },
    { key: "-", run: (view) => resizeSelected(view, -1) },
    { key: "0", run: resetSelectedSize },
  ]),
);

const SINGLE_EMBED_SELECTED_ATTR = "singleEmbedSelected";

function syncSingleEmbedSelectedAttr(view: EditorView): void {
  const active =
    view.state.facet(renderModeFacet) === "live" &&
    selectedWidget(view.state) !== null;
  if (active) {
    view.contentDOM.dataset[SINGLE_EMBED_SELECTED_ATTR] = "true";
  } else {
    delete view.contentDOM.dataset[SINGLE_EMBED_SELECTED_ATTR];
  }
}

class SingleEmbedSelectionAttrPlugin {
  constructor(private readonly view: EditorView) {
    queueMicrotask(() => syncSingleEmbedSelectedAttr(this.view));
  }

  update(_update: ViewUpdate): void {
    // Decoration sets settle right after plugin updates; the updateListener
    // below keeps the attribute in sync post-update.
  }

  destroy(): void {
    delete this.view.contentDOM.dataset[SINGLE_EMBED_SELECTED_ATTR];
  }
}

const SINGLE_EMBED_SELECTION_THEME = EditorView.baseTheme({
  ".cm-content[data-single-embed-selected='true']": {
    // Hide the stray native caret Chromium draws next to a selected
    // contenteditable="false" embed when drawSelection() is disabled.
    caretColor: "transparent",
  },
});

const singleEmbedSelectionAttrPlugin = ViewPlugin.fromClass(
  SingleEmbedSelectionAttrPlugin,
);

export const embedSelectionExtension: Extension = [
  embedKeymap,
  SINGLE_EMBED_SELECTION_THEME,
  singleEmbedSelectionAttrPlugin,
  EditorView.updateListener.of((update) => {
    if (
      update.docChanged ||
      update.selectionSet ||
      update.transactions.some((tr) => tr.effects.length > 0)
    ) {
      syncSingleEmbedSelectedAttr(update.view);
    }
  }),
];
