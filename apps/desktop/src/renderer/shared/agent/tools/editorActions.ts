/**
 * Editor mutation & viewport driving tools: `editor_type` and `editor_scroll`.
 */
import type { EditorView } from "@codemirror/view";
import { getAppRuntime } from "../../actions/appRuntimeRef";
import { requireView } from "./preview";
import {
  assertWindowVisible,
  nextFrameSafe,
  occludedWindowError,
} from "./visibility";

const MAX_PASTE_CHARS = 20_000;
const MAX_TYPE_CHARS = 200;
const MAX_SCROLL_STEPS = 60;

const SCROLL_TARGETS = ["top", "middle", "bottom", "line", "delta"] as const;
type ScrollTarget = (typeof SCROLL_TARGETS)[number];

function flushMeasure(view: EditorView, operation: string): Promise<void> {
  assertWindowVisible(operation);
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  let settled = false;
  const timer = setTimeout(() => {
    if (settled) return;
    settled = true;
    reject(
      occludedWindowError(
        operation,
        "requestMeasure did not run within 750ms",
      ),
    );
  }, 750);
  const finish = () => {
    if (settled) return;
    settled = true;
    clearTimeout(timer);
    resolve();
  };
  view.requestMeasure({
    read: () => {
      finish();
      return null;
    },
  });
  return promise;
}

export async function editorType(args: {
  path?: string;
  text: string;
  mode?: "type" | "paste" | "replace-line";
  perFrame?: boolean;
  replaceRange?: { from: number; to: number };
}): Promise<unknown> {
  if (typeof args.text !== "string") {
    throw new Error("editor_type requires a string `text`");
  }
  const mode = args.mode ?? "type";
  if (mode !== "type" && mode !== "paste" && mode !== "replace-line") {
    throw new Error(
      `editor_type: unsupported mode "${String(mode)}"; use type, paste, or replace-line`,
    );
  }
  if (args.text.length > MAX_PASTE_CHARS) {
    throw new Error(
      `editor_type: text length ${args.text.length} exceeds ${MAX_PASTE_CHARS} limit`,
    );
  }
  if (mode === "type") {
    const charCount = [...args.text].length;
    if (charCount === 0 && !args.replaceRange) {
      throw new Error(
        "editor_type: `text` cannot be empty in `type` mode without `replaceRange`",
      );
    }
    if (charCount > MAX_TYPE_CHARS) {
      throw new Error(
        `editor_type: character-by-character type mode caps at ${MAX_TYPE_CHARS} chars (got ${charCount}); use mode: "paste" for larger payloads`,
      );
    }
  } else if (mode === "paste" && args.text.length === 0 && !args.replaceRange) {
    throw new Error(
      "editor_type: `text` cannot be empty in `paste` mode without `replaceRange`",
    );
  }

  const { path, view } = requireView("editor_type", args.path);
  assertWindowVisible("editor_type");
  if (!view.hasFocus) view.focus();

  const started = performance.now();
  let steps = 0;

  if (args.replaceRange) {
    const docLen = view.state.doc.length;
    const from = Math.max(0, Math.min(docLen, Math.trunc(args.replaceRange.from)));
    const to = Math.max(from, Math.min(docLen, Math.trunc(args.replaceRange.to)));
    view.dispatch({
      changes: { from, to, insert: args.text },
      selection: { anchor: from + args.text.length },
      userEvent: mode === "paste" ? "input.paste" : "input",
      scrollIntoView: true,
    });
    steps = 1;
    await nextFrameSafe("editor_type");
  } else if (mode === "paste") {
    const sel = view.state.selection.main;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: args.text },
      selection: { anchor: sel.from + args.text.length },
      userEvent: "input.paste",
      scrollIntoView: true,
    });
    steps = 1;
    await nextFrameSafe("editor_type");
  } else if (mode === "replace-line") {
    const sel = view.state.selection.main;
    const line = view.state.doc.lineAt(sel.head);
    view.dispatch({
      changes: { from: line.from, to: line.to, insert: args.text },
      selection: { anchor: line.from + args.text.length },
      userEvent: "input",
      scrollIntoView: true,
    });
    steps = 1;
    await nextFrameSafe("editor_type");
  } else {
    const chars = [...args.text];
    for (const ch of chars) {
      const sel = view.state.selection.main;
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: ch },
        selection: { anchor: sel.from + ch.length },
        userEvent: "input.type",
        scrollIntoView: true,
      });
      steps += 1;
      if (args.perFrame === true) {
        await nextFrameSafe("editor_type");
      }
    }
    if (args.perFrame !== true) {
      await nextFrameSafe("editor_type");
    }
  }

  await flushMeasure(view, "editor_type");
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  return {
    path,
    mode,
    charsInserted: args.text.length,
    steps,
    cursor: {
      line: line.number,
      column: head - line.from + 1,
      head,
    },
    docLines: view.state.doc.lines,
    docChars: view.state.doc.length,
    dirty: getAppRuntime()?.app.documentAuthority.isDirty(path) ?? false,
    elapsedMs: Math.round((performance.now() - started) * 10) / 10,
  };
}

function readScrollSnapshot(view: EditorView) {
  const scrollDOM = view.scrollDOM;
  const doc = view.state.doc;
  const fromLine = doc.lineAt(Math.min(view.viewport.from, doc.length)).number;
  const toLine = doc.lineAt(Math.min(view.viewport.to, doc.length)).number;
  return {
    scrollTop: Math.round(scrollDOM.scrollTop),
    scrollHeight: Math.round(scrollDOM.scrollHeight),
    clientHeight: Math.round(scrollDOM.clientHeight),
    visibleFromLine: fromLine,
    visibleToLine: toLine,
    viewportRanges: view.visibleRanges.length,
  };
}

export async function editorScroll(args: {
  path?: string;
  target: string;
  line?: number;
  deltaPx?: number;
  steps?: number;
}): Promise<unknown> {
  if (!(SCROLL_TARGETS as readonly string[]).includes(args.target)) {
    throw new Error(
      `editor_scroll: invalid target "${String(args.target)}"; use ${SCROLL_TARGETS.join(", ")}`,
    );
  }
  const target = args.target as ScrollTarget;
  if (target === "line" && typeof args.line !== "number") {
    throw new Error("editor_scroll: target `line` requires a numeric `line`");
  }
  if (target === "delta" && typeof args.deltaPx !== "number") {
    throw new Error("editor_scroll: target `delta` requires a numeric `deltaPx`");
  }

  const { path, view } = requireView("editor_scroll", args.path);
  assertWindowVisible("editor_scroll");
  const started = performance.now();
  const before = readScrollSnapshot(view);
  const maxScroll = Math.max(
    0,
    view.scrollDOM.scrollHeight - view.scrollDOM.clientHeight,
  );

  let destTop = before.scrollTop;
  if (target === "top") {
    destTop = 0;
  } else if (target === "middle") {
    destTop = Math.round(maxScroll / 2);
  } else if (target === "bottom") {
    destTop = maxScroll;
  } else if (target === "line") {
    const doc = view.state.doc;
    const lineNum = Math.trunc(args.line!);
    if (!Number.isFinite(lineNum) || lineNum < 1 || lineNum > doc.lines) {
      throw new Error(
        `editor_scroll: line ${args.line} is outside 1..${doc.lines} in ${path}`,
      );
    }
    const pos = doc.line(lineNum).from;
    const block = view.lineBlockAt(pos);
    destTop = Math.max(0, Math.min(maxScroll, Math.round(block.top)));
  } else if (target === "delta") {
    destTop = Math.max(
      0,
      Math.min(maxScroll, Math.round(before.scrollTop + args.deltaPx!)),
    );
  }

  const steps = Math.max(
    1,
    Math.min(MAX_SCROLL_STEPS, Math.trunc(args.steps ?? 1)),
  );
  for (let i = 1; i <= steps; i += 1) {
    view.scrollDOM.scrollTop = Math.round(
      before.scrollTop + ((destTop - before.scrollTop) * i) / steps,
    );
    await nextFrameSafe("editor_scroll");
  }
  await flushMeasure(view, "editor_scroll");
  const after = readScrollSnapshot(view);

  return {
    path,
    target,
    steps,
    before,
    after,
    elapsedMs: Math.round((performance.now() - started) * 10) / 10,
  };
}
