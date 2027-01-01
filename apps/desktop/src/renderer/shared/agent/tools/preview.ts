/**
 * Preview tools: `preview_state` and `editor_select`.
 *
 * The editor's live-preview build is the only answer to "is this marker
 * concealed, is that range atomic, do two replaces overlap" — the DOM cannot
 * show a widget-less replace at all. Both tools address an editor by note path
 * (default: the active note) and delegate: `preview_state` summarizes the
 * field, `editor_select` dispatches a selection, exactly as the app does.
 */
import { inspectPreview } from "@workspace/editor/preview-inspect";
import type { PreviewInspection } from "@workspace/editor/preview-inspect";
import { livePreviewField } from "@workspace/editor/live-preview";
import type { EditorView } from "@codemirror/view";
import { getEditorControllerRegistry } from "../../../features/editor/runtime";
import { getActiveNote } from "../../hooks/useActiveNote";
import { resolveActiveController } from "../../actions/activeEditor";
import {
  assertWindowVisible,
  nextFrameSafe,
  occludedWindowError,
} from "./visibility";

/** The editor for `path`, or for the active note when `path` is omitted. A
 *  background pane is addressable on purpose: the blur contract is about the
 *  pane that does NOT have focus. */
function resolveView(path: string | undefined): {
  path: string | null;
  view: EditorView | null;
} {
  if (path) {
    const controller = getEditorControllerRegistry()?.findByPath(path);
    return { path, view: controller?.getView?.() ?? null };
  }
  const note = getActiveNote();
  return {
    path: note?.path ?? null,
    view: resolveActiveController()?.getView?.() ?? null,
  };
}

export function requireView(
  tool: string,
  path: string | undefined,
): { path: string; view: EditorView } {
  const resolved = resolveView(path);
  if (!resolved.view || !resolved.path) {
    throw new Error(
      `${tool}: no editor view for ${path ?? "the active note"}. Open the note in a markdown tab, then retry.`,
    );
  }
  return { path: resolved.path, view: resolved.view };
}

export interface PreviewStatePayload extends PreviewInspection {
  path: string;
  /** Built focus lags a DOM focus change by one frame; re-call when
   *  `focus.built !== focus.dom`. */
  focusNote?: string;
}

export function previewState(args: {
  path?: string;
  limit?: number;
}): PreviewStatePayload {
  const { path, view } = requireView("preview_state", args.path);
  const build = view.state.field(livePreviewField, false);
  if (!build) {
    throw new Error(
      `preview_state: ${path} has no live-preview field (source-mode surface). Switch the tab to live or reading view.`,
    );
  }
  const payload: PreviewStatePayload = {
    path,
    ...inspectPreview(view.state, build, {
      view,
      domFocus: view.hasFocus,
      limit: args.limit,
    }),
  };
  if (payload.focus.built !== payload.focus.dom) {
    payload.focusNote =
      "focus.built lags focus.dom by one frame; re-call preview_state before drawing a conclusion";
  }
  return payload;
}

export interface ReflowMeasurement {
  focused: boolean;
  /** CM's total content height in pixels (documented; computed from layout). */
  contentHeight: number;
  scrollHeight: number;
  clientHeight: number;
  scrollTop: number;
  caretTop: number | null;
  caretHeight: number | null;
}

export interface PreviewReflowPayload {
  path: string;
  line: number;
  column: number;
  startedFocused: boolean;
  blurred: ReflowMeasurement;
  focused: ReflowMeasurement;
  /** Content height moved between the two focus states: the reveal reflowed. */
  reflowed: boolean;
  contentHeightDelta: number;
  caretHeightDelta: number | null;
}

/** Wait until the DOM and the preview field agree on `focused`. The field
 *  records focus from a timer, so this is a condition wait, not a sleep. */
async function setEditorFocus(
  view: EditorView,
  focused: boolean,
): Promise<void> {
  if (view.hasFocus !== focused) {
    if (focused) view.focus();
    else view.contentDOM.blur();
  }
  for (let frame = 0; frame < 8; frame += 1) {
    const build = view.state.field(livePreviewField, false);
    if (view.hasFocus === focused && (!build || build.hasFocus === focused))
      return;
    await nextFrameSafe("preview_reflow");
  }
}

/** Read real layout through CM's measure cycle: the callback runs after the DOM
 *  is updated and flushed, so heights are the painted ones. */
function measureEditor(view: EditorView): Promise<ReflowMeasurement> {
  const { promise, resolve, reject } = Promise.withResolvers<ReflowMeasurement>();
  let settled = false;
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    reject(
      occludedWindowError(
        "preview_reflow",
        "requestMeasure did not run within 750ms",
      ),
    );
  }, 750);
  const finish = (measurement: ReflowMeasurement) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    resolve(measurement);
  };
  view.requestMeasure({
    read: (measured) => {
      const head = measured.state.selection.main.head;
      const rect = measured.coordsAtPos(head);
      finish({
        focused: measured.hasFocus,
        contentHeight: measured.contentHeight,
        scrollHeight: measured.scrollDOM.scrollHeight,
        clientHeight: measured.scrollDOM.clientHeight,
        scrollTop: measured.scrollDOM.scrollTop,
        caretTop: rect ? rect.top : null,
        caretHeight: rect ? rect.bottom - rect.top : null,
      });
      return null;
    },
  });
  return promise;
}

/**
 * Toggle blur → focus with the caret where it is and report the geometry of
 * both states. The reveal swaps concealed markers for muted characters; a
 * height change here is the reflow this probe exists to catch. The focus state
 * found on entry is restored before returning.
 */
export async function previewReflow(args: {
  path?: string;
}): Promise<PreviewReflowPayload> {
  const { path, view } = requireView("preview_reflow", args.path);
  assertWindowVisible("preview_reflow");
  const startedFocused = view.hasFocus;
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);

  await setEditorFocus(view, false);
  const blurred = await measureEditor(view);
  await setEditorFocus(view, true);
  if (!view.hasFocus) {
    throw new Error(
      "preview_reflow: the editor could not take focus (is the app window in the background?). Bring it forward, then retry.",
    );
  }
  const focused = await measureEditor(view);
  await setEditorFocus(view, startedFocused);

  const contentHeightDelta = Math.abs(
    focused.contentHeight - blurred.contentHeight,
  );
  const caretHeightDelta =
    focused.caretHeight === null || blurred.caretHeight === null
      ? null
      : Math.abs(focused.caretHeight - blurred.caretHeight);
  return {
    path,
    line: line.number,
    column: head - line.from + 1,
    startedFocused,
    blurred,
    focused,
    reflowed:
      contentHeightDelta > 0.01 ||
      Math.abs(focused.scrollHeight - blurred.scrollHeight) > 0.01 ||
      (caretHeightDelta !== null && caretHeightDelta > 0.01),
    contentHeightDelta: Math.round(contentHeightDelta * 100) / 100,
    caretHeightDelta:
      caretHeightDelta === null
        ? null
        : Math.round(caretHeightDelta * 100) / 100,
  };
}

/** Caret position in document and pixels, read through a measure pass. */
export interface CaretSnapshot {
  head: number;
  line: number;
  column: number;
  top: number | null;
  bottom: number | null;
  left: number | null;
}

export interface EditorMovePayload {
  path: string;
  key: string;
  shift: boolean;
  /** CM's keymap consumed the event. */
  handled: boolean;
  domFocus: boolean;
  before: CaretSnapshot;
  after: CaretSnapshot;
  /** Signed character delta. A concealed run of N chars shows |movedBy| = N
   *  when the caret crossed it in one press; 1 means it stopped inside. */
  movedBy: number;
  /** The caret stayed on the same visual row (no vertical drift). */
  sameRow: boolean | null;
}

export interface EditorSelectPayload {
  path: string;
  line: number;
  column: number;
  head: number;
  domFocus: boolean;
  focusNote?: string;
}

/** Keys this probe dispatches. Every one is a command key: it moves the caret,
 *  changes the selection, or runs a bound edit — none inserts text. */
const MOVE_KEYS: Record<string, true> = Object.freeze({
  ArrowLeft: true,
  ArrowRight: true,
  ArrowUp: true,
  ArrowDown: true,
  Home: true,
  End: true,
  Enter: true,
  Tab: true,
  Escape: true,
  Space: true,
  Backspace: true,
  Delete: true,
  "+": true,
  "=": true,
  "-": true,
  "0": true,
});

function caretSnapshot(view: EditorView): Promise<CaretSnapshot> {
  assertWindowVisible("editor_move");
  const { promise, resolve, reject } = Promise.withResolvers<CaretSnapshot>();
  let settled = false;
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    reject(
      occludedWindowError(
        "editor_move",
        "requestMeasure did not run within 750ms",
      ),
    );
  }, 750);
  const finish = (snapshot: CaretSnapshot) => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    resolve(snapshot);
  };
  view.requestMeasure({
    read: (measured) => {
      const head = measured.state.selection.main.head;
      const line = measured.state.doc.lineAt(head);
      const rect = measured.coordsAtPos(head);
      finish({
        head,
        line: line.number,
        column: head - line.from + 1,
        top: rect ? rect.top : null,
        bottom: rect ? rect.bottom : null,
        left: rect ? rect.left : null,
      });
      return null;
    },
  });
  return promise;
}

/**
 * Dispatch one real keydown through the editor's keymap and report where the
 * caret was and went, in text and pixels. This is the only way to observe
 * atomic-range skipping: the keymap moves the caret, and a concealed run must
 * be crossed in one press (`|movedBy|` equals the run length). Command keys
 * (Enter, Tab, Escape, Space, + = - 0, Backspace, Delete) run their bindings,
 * so an embed's select → edit → resize path is observable too.
 *
 * The event is dispatched on the content DOM with `bubbles: false`, so app-wide
 * shortcuts never see it; only the editor's own keymap runs.
 */
export async function editorMove(args: {
  path?: string;
  key: string;
  shift?: boolean;
}): Promise<EditorMovePayload> {
  if (MOVE_KEYS[args.key] !== true) {
    throw new Error(
      `editor_move: unsupported key "${args.key}"; use ${Object.keys(MOVE_KEYS).join(", ")}`,
    );
  }
  const { path, view } = requireView("editor_move", args.path);
  const before = await caretSnapshot(view);
  const event = new KeyboardEvent("keydown", {
    // `keymap` normalizes the binding name "Space" to the DOM's `" "`; the
    // probe must carry the same value a real keydown does, or it matches
    // nothing.
    key: args.key === "Space" ? " " : args.key,
    shiftKey: args.shift === true,
    bubbles: false,
    cancelable: true,
  });
  view.contentDOM.dispatchEvent(event);
  const after = await caretSnapshot(view);
  return {
    path,
    key: args.key,
    shift: args.shift === true,
    handled: event.defaultPrevented,
    domFocus: view.hasFocus,
    before,
    after,
    movedBy: after.head - before.head,
    sameRow:
      before.top === null || after.top === null
        ? null
        : Math.abs(after.top - before.top) < 1,
  };
}

/**
 * Place the caret by document line/column, optionally focusing or blurring the
 * editor. A debug action: it moves the user's selection in that note.
 */
export function editorSelect(args: {
  path?: string;
  line: number;
  column?: number;
  focus?: boolean;
}): EditorSelectPayload {
  const { path, view } = requireView("editor_select", args.path);
  const doc = view.state.doc;
  const lineNumber = Math.trunc(args.line);
  if (
    !Number.isFinite(lineNumber) ||
    lineNumber < 1 ||
    lineNumber > doc.lines
  ) {
    throw new Error(
      `editor_select: line ${args.line} is outside 1..${doc.lines} in ${path}`,
    );
  }
  const line = doc.line(lineNumber);
  const column = Math.max(1, Math.trunc(args.column ?? 1));
  const head = Math.min(line.to, line.from + column - 1);
  view.dispatch({ selection: { anchor: head }, scrollIntoView: true });
  if (args.focus === true) view.focus();
  else if (args.focus === false) view.contentDOM.blur();

  const payload: EditorSelectPayload = {
    path,
    line: line.number,
    column: head - line.from + 1,
    head,
    domFocus: view.hasFocus,
  };
  if (args.focus !== undefined) {
    payload.focusNote =
      "the preview field records focus one frame later; call preview_state and re-call if focus.built !== focus.dom";
  }
  return payload;
}
