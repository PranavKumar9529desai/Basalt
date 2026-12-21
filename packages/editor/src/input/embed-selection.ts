/**
 * Keyboard & pointer interaction for `image embed`s (ADR-0146):
 * - Parallel `object focus` (`objectFocusField`) for a single clicked or
 *   arrow-focused `image embed` (local or remote), keeping the caret collapsed
 *   at the edge so single-image focus never bleeds into range selection.
 * - `Prec.high` keymap (below popup/autocomplete `Prec.highest` keymaps),
 *   guarded by `completionStatus(state) !== "active"` and scoped strictly to
 *   `object focus` and active `"image"` / `"table"` edit sessions.
 * - Outside `mousedown` on `scrollDOM` and blur immediately clear `object focus`.
 */
import { completionStatus } from "@codemirror/autocomplete";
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
import { embedFieldInsertPos, embedFieldRanges } from "./embed-utils";
import { embedWidgetAtSpan, findEmbedWidget } from "./embed-lookup";
import {
  objectFocusField,
  setObjectFocus,
  type FocusedObject,
} from "./object-focus";
import { imageEditPreviewExtension } from "./image-edit-preview";
import {
  editSessionField,
  setEditSession,
  type EditSession,
} from "../preview/edit-session";
import { renderModeFacet } from "../preview/render-mode";

function popupActive(state: EditorState): boolean {
  return completionStatus(state) === "active";
}

function focusedObject(state: EditorState): FocusedObject | null {
  return state.field(objectFocusField, false) ?? null;
}

function focusedWidget(state: EditorState) {
  const focused = focusedObject(state);
  if (!focused) return null;
  return embedWidgetAtSpan(state, focused.from, focused.to);
}

function focusedMediaWidget(state: EditorState) {
  const widget = focusedWidget(state);
  if (!widget) return null;
  const descriptor = (widget as { descriptor?: { specId?: string } }).descriptor;
  if (descriptor?.specId !== undefined) {
    return descriptor.specId === "media" ? widget : null;
  }
  return typeof widget.resize === "function" ||
    typeof widget.resetSize === "function"
    ? widget
    : null;
}

function activeImageSession(state: EditorState): EditSession | null {
  const session = state.field(editSessionField, false);
  return session?.kind === "image" ? session : null;
}

/** Enter an `"image"` edit session and focus a target field segment. */
function openImageEditAtField(
  view: EditorView,
  from: number,
  to: number,
  ids: EmbedFieldId[],
): boolean {
  if (from >= to) return false;
  const state = view.state;
  const text = state.doc.sliceString(from, to);
  const fields = embedFieldRanges(text, from);
  let target: { anchor: number; head: number } | null = null;
  for (const id of ids) {
    const field = fields.find((candidate) => candidate.id === id);
    if (field) {
      target = { anchor: field.to, head: field.from };
      break;
    }
  }
  if (!target) {
    const at = embedFieldInsertPos(text, from);
    target = { anchor: at, head: at };
  }
  const el = view.contentDOM.querySelector<HTMLElement>(
    `[data-widget-from="${from}"][data-widget-to="${to}"] .cm-embed-media`,
  );
  const reservedHeight = el?.offsetHeight || null;
  view.focus();
  view.dispatch({
    selection: target,
    effects: [
      setObjectFocus.of(null),
      setEditSession.of({
        from,
        to,
        kind: "image",
        reservedHeight,
        textRowHeight: view.defaultLineHeight,
      }),
    ],
    scrollIntoView: true,
  });
  return true;
}

/** ArrowRight focuses the image at the caret's start edge and exits a focused
 *  one to its end edge; ArrowLeft mirrors. Never enters raw source. */
function enterOrExit(view: EditorView, forward: boolean): boolean {
  const state = view.state;
  if (popupActive(state)) return false;

  const focused = focusedObject(state);
  if (focused) {
    view.dispatch({
      selection: EditorSelection.cursor(forward ? focused.to : focused.from),
      effects: setObjectFocus.of(null),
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
    selection: EditorSelection.cursor(forward ? widget.from : widget.to),
    effects: [
      setEditSession.of(null),
      setObjectFocus.of({ from: widget.from, to: widget.to }),
    ],
  });
  return true;
}

/** Enter: in an `"image"` edit session, leave editing and return to `object focus`.
 *  On a focused image, enter its `"image"` edit session selecting `url`. */
function editUrl(view: EditorView): boolean {
  const state = view.state;
  if (popupActive(state)) return false;

  const session = activeImageSession(state);
  if (session) {
    view.dispatch({
      selection: EditorSelection.cursor(session.from),
      effects: [
        setEditSession.of(null),
        setObjectFocus.of({ from: session.from, to: session.to }),
      ],
    });
    return true;
  }

  const focused = focusedObject(state);
  if (!focused) return false;
  return openImageEditAtField(view, focused.from, focused.to, ["url"]);
}

/** Tab: cycles `url -> alias -> width` strictly inside an `"image"` edit session
 *  when autocomplete is closed; on a focused image, opens the session on alias/width. */
function editAlias(view: EditorView): boolean {
  const state = view.state;
  if (popupActive(state)) return false;

  const session = activeImageSession(state);
  if (session) {
    const fields = embedFieldRanges(
      state.doc.sliceString(session.from, session.to),
      session.from,
    );
    if (fields.length === 0) return false;
    const head = state.selection.main.head;
    const index = fields.findIndex(
      (field) => head >= field.from && head <= field.to,
    );
    const next =
      index === -1 ? fields[0] : fields[(index + 1) % fields.length];
    view.dispatch({ selection: { anchor: next.to, head: next.from } });
    return true;
  }

  const focused = focusedObject(state);
  if (!focused) return false;
  return openImageEditAtField(view, focused.from, focused.to, [
    "alias",
    "width",
  ]);
}

/** Escape state machine (ADR-0146):
 *  - `"image"` edit session -> `object focus`
 *  - `object focus` -> cleared (collapsed caret, never reveals raw text)
 *  - `"table"` edit session -> cleared (back to rendered table)
 *  - caret-reveal edit session -> cleared + collapsed caret */
function exitEmbed(view: EditorView): boolean {
  const state = view.state;
  if (state.facet(renderModeFacet) !== "live") return false;
  if (popupActive(state)) return false;

  const session = state.field(editSessionField, false);
  if (session) {
    if (session.kind === "image") {
      view.dispatch({
        selection: EditorSelection.cursor(session.from),
        effects: [
          setEditSession.of(null),
          setObjectFocus.of({ from: session.from, to: session.to }),
        ],
      });
      return true;
    }
    if (session.kind === "table") {
      const main = state.selection.main;
      view.dispatch({
        ...(main.empty ? {} : { selection: EditorSelection.cursor(main.from) }),
        effects: setEditSession.of(null),
      });
      return true;
    }
    const main = state.selection.main;
    view.dispatch({
      selection: EditorSelection.cursor(main.from),
      effects: setEditSession.of(null),
    });
    return true;
  }

  const focused = focusedObject(state);
  if (focused) {
    view.dispatch({ effects: setObjectFocus.of(null) });
    return true;
  }

  return false;
}

/** Backspace/Delete on a focused image deletes the raw span and clears focus. */
function deleteFocusedObject(view: EditorView): boolean {
  if (popupActive(view.state)) return false;
  const focused = focusedObject(view.state);
  if (!focused) return false;
  view.dispatch({
    changes: { from: focused.from, to: focused.to, insert: "" },
    selection: EditorSelection.cursor(focused.from),
    effects: setObjectFocus.of(null),
    userEvent: "delete.selection",
  });
  return true;
}

/** Space: open the image lightbox. Consumed while an image has object focus. */
function openSelected(view: EditorView): boolean {
  if (popupActive(view.state)) return false;
  const widget = focusedWidget(view.state);
  if (!widget) return false;
  widget.open?.(view);
  return true;
}

function resizeSelected(view: EditorView, steps: number): boolean {
  if (popupActive(view.state)) return false;
  const widget = focusedMediaWidget(view.state);
  if (!widget?.resize) return false;
  widget.resize(view, steps);
  return true;
}

function resetSelectedSize(view: EditorView): boolean {
  if (popupActive(view.state)) return false;
  const widget = focusedMediaWidget(view.state);
  if (!widget?.resetSize) return false;
  widget.resetSize(view);
  return true;
}

/** High precedence so active popup/autocomplete keymaps run first. */
const embedKeymap = Prec.high(
  keymap.of([
    { key: "ArrowRight", run: (view) => enterOrExit(view, true) },
    { key: "ArrowLeft", run: (view) => enterOrExit(view, false) },
    { key: "Enter", run: editUrl },
    { key: "Tab", run: editAlias },
    { key: "Escape", run: exitEmbed },
    { key: "Backspace", run: deleteFocusedObject },
    { key: "Delete", run: deleteFocusedObject },
    { key: "Space", run: openSelected },
    { key: "+", run: (view) => resizeSelected(view, 1) },
    { key: "=", run: (view) => resizeSelected(view, 1) },
    { key: "-", run: (view) => resizeSelected(view, -1) },
    { key: "0", run: resetSelectedSize },
  ]),
);

const OBJECT_FOCUS_CLASS = "is-object-focused";
const EDITOR_OBJECT_FOCUS_CLASS = "cm-object-focused";

function syncObjectFocusDom(view: EditorView): void {
  const focused =
    view.state.facet(renderModeFacet) === "live"
      ? focusedObject(view.state)
      : null;
  view.dom.classList.toggle(EDITOR_OBJECT_FOCUS_CLASS, focused !== null);
  const current = view.contentDOM.querySelectorAll(`.${OBJECT_FOCUS_CLASS}`);
  for (const el of current) el.classList.remove(OBJECT_FOCUS_CLASS);
  if (!focused) return;
  const host = view.contentDOM.querySelector<HTMLElement>(
    `[data-widget-from="${focused.from}"][data-widget-to="${focused.to}"]`,
  );
  if (!host) return;
  const media = host.querySelector<HTMLElement>(".cm-embed-media") ?? host;
  media.classList.add(OBJECT_FOCUS_CLASS);
}

class ObjectFocusDomPlugin {
  private readonly onScrollMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0) return;
    const raw = event.target as Node | null;
    const target = raw instanceof Element ? raw : raw?.parentElement ?? null;

    if (focusedObject(this.view.state)) {
      if (
        !target?.closest(
          `.${OBJECT_FOCUS_CLASS}, .cm-embed-actions, .cm-embed-resize-handle`,
        )
      ) {
        this.view.dispatch({ effects: setObjectFocus.of(null) });
      }
      return;
    }

    const session = this.view.state.field(editSessionField, false);
    if (session && !target?.closest(".cm-line, .cm-block-frame")) {
      const main = this.view.state.selection.main;
      const collapse =
        !main.empty && main.from >= session.from && main.to <= session.to;
      this.view.dispatch({
        ...(collapse
          ? { selection: EditorSelection.cursor(session.from) }
          : {}),
        effects: setEditSession.of(null),
      });
    }
  };

  constructor(private readonly view: EditorView) {
    view.scrollDOM.addEventListener("mousedown", this.onScrollMouseDown);
    queueMicrotask(() => syncObjectFocusDom(this.view));
  }

  update(_update: ViewUpdate): void {}

  destroy(): void {
    this.view.scrollDOM.removeEventListener("mousedown", this.onScrollMouseDown);
    this.view.dom.classList.remove(EDITOR_OBJECT_FOCUS_CLASS);
  }
}

const OBJECT_FOCUS_THEME = EditorView.baseTheme({
  [`&.cm-focused.${EDITOR_OBJECT_FOCUS_CLASS} .cm-content`]: {
    caretColor: "transparent",
  },
});

const objectFocusDomPlugin = ViewPlugin.fromClass(ObjectFocusDomPlugin);

const objectFocusBlurClear = EditorView.focusChangeEffect.of(
  (_state, focusing) => (focusing ? null : setObjectFocus.of(null)),
);

const objectFocusClipboard = EditorView.domEventHandlers({
  copy(event, view) {
    const focused = focusedObject(view.state);
    if (!focused) return false;
    const text = view.state.doc.sliceString(focused.from, focused.to);
    event.clipboardData?.setData("text/plain", text);
    event.preventDefault();
    return true;
  },
  cut(event, view) {
    const focused = focusedObject(view.state);
    if (!focused) return false;
    const text = view.state.doc.sliceString(focused.from, focused.to);
    event.clipboardData?.setData("text/plain", text);
    event.preventDefault();
    view.dispatch({
      changes: { from: focused.from, to: focused.to, insert: "" },
      selection: EditorSelection.cursor(focused.from),
      effects: setObjectFocus.of(null),
      userEvent: "delete.cut",
    });
    return true;
  },
});

export const embedSelectionExtension: Extension = [
  objectFocusField,
  imageEditPreviewExtension,
  embedKeymap,
  OBJECT_FOCUS_THEME,
  objectFocusDomPlugin,
  objectFocusBlurClear,
  objectFocusClipboard,
  EditorView.updateListener.of((update) => {
    if (
      update.docChanged ||
      update.selectionSet ||
      update.viewportChanged ||
      update.transactions.some((tr) => tr.effects.length > 0)
    ) {
      syncObjectFocusDom(update.view);
    }
  }),
];
