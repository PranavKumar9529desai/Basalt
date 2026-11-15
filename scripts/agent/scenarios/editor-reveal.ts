/**
 * `editor.reveal` — the skill's eight-step reveal loop as one script.
 *
 * Same facts as eight `agent:call` invocations, one process and one connection,
 * and one verdict line when everything holds. Run it with:
 *
 *   bun run agent:run scripts/agent/scenarios/editor-reveal.ts [--note path.md]
 *
 * Steps, each naming the fact it establishes:
 *   1. mount the note's editor (a deferred tab has no view to inspect)
 *   2. baseline build — no overlapping replaces, and a concealed construct exists
 *   3. caret on that line, focused: the row is revealed and carries a mark
 *   4. same line, blurred: the row is concealed again with the caret still there
 *   5. blurred vs focused geometry: the reveal changed no height
 *   6. caret restored to where it was found
 *
 * Reach is checked, not assumed: a note with nothing concealed fails check 2
 * instead of passing vacuously.
 */
import { arg } from "../args";
import { check, report, waitFor } from "../checks";
import { session } from "../session";

interface EditorPayload {
  path: string | null;
  hasEditor: boolean;
  cursor: { line: number; column: number } | null;
}

interface ConcealedRow {
  line: number;
  from: number;
  to: number;
  text: string;
  atomic: boolean;
}

interface PreviewPayload {
  path: string;
  focus: { built: boolean; dom: boolean };
  counts: { concealed: number };
  cursor: { line: number; head: number; marks: string[] };
  concealed: { items: ConcealedRow[]; total: number; truncated: boolean };
  overlaps: unknown[];
}

interface NotePayload {
  path: string;
  content: string;
}

interface TabListPayload {
  items: { path: string }[];
  total: number;
  truncated: boolean;
}

interface ReflowPayload {
  reflowed: boolean;
  contentHeightDelta: number;
  caretHeightDelta: number | null;
  startedFocused: boolean;
}

const started = Date.now();
const api = await session();

// 1. The editor must be mounted: every other tool reads a live view.
const before = await api.call<EditorPayload>("editor_state");
const path = arg("note") ?? before.path;
if (!path) {
  throw new Error("editor.reveal: no active note — pass --note <vault-relative path>");
}

// `note_open` opens a tab for any string, so a typo would quietly assert against
// whatever document is already mounted. The Rust index decides what exists.
const stem = path.endsWith(".md") ? path.slice(0, -3) : path;
const matches = await api.call<TabListPayload>("search", { query: stem, limit: 20 });
if (!matches.items.some((item) => item.path === path)) {
  throw new Error(
    `editor.reveal: no note at ${path}. Find the path first: agent:call search '{"query":"${stem}"}'`,
  );
}

// Remember whether this run is responsible for the tab, so it does not leave one
// behind in the user's workspace. A truncated list cannot prove absence, so it
// never authorizes a close.
const openTabs = await api.call<TabListPayload>("list_tabs", { limit: 50 });
const openedHere =
  !openTabs.truncated && !openTabs.items.some((tab) => tab.path === path);

await api.call("note_open", { path });
const editor = await waitFor(
  "editor mounted",
  () => api.call<EditorPayload>("editor_state"),
  (state) => state.path === path && state.hasEditor,
);
const restored = editor.cursor;

/** Re-read until the preview field's focus matches the DOM's, one frame late otherwise. */
async function settledFocus(expect: boolean): Promise<PreviewPayload> {
  return waitFor(
    `focus ${expect ? "gained" : "lost"}`,
    () => api.call<PreviewPayload>("preview_state", { path }),
    (state) => state.focus.built === state.focus.dom && state.focus.dom === expect,
  );
}

// 2. Baseline: overlaps are always a bug, and a note with nothing concealed
//    cannot exercise the reveal at all.
const baseline = await api.call<PreviewPayload>("preview_state", { path });
check(
  "no overlapping replace decorations",
  baseline.overlaps.length === 0,
  `${baseline.overlaps.length} overlaps: ${JSON.stringify(baseline.overlaps)}`,
);
const row = baseline.concealed.items[0];
check(
  "note has a concealed construct to reveal",
  row !== undefined,
  `${path} conceals nothing; pass --note with a heading, emphasis, or fenced block`,
);
if (!row) {
  process.exitCode = report("editor.reveal", Date.now() - started);
} else {
  // 3. Put the caret inside the concealed range. Line 1 is not good enough:
  //    reveal follows the construct under the caret, and a line can hold many.
  const lineText = await api.call<NotePayload>("read_note", {
    path,
    startLine: row.line,
    endLine: row.line,
  });
  const column = lineText.content.indexOf(row.text) + 1;
  check(
    `concealed text ${JSON.stringify(row.text)} is locatable on line ${row.line}`,
    column > 0,
    `line text: ${JSON.stringify(lineText.content)}`,
  );
  if (column > 0) {
    await api.call("editor_select", { path, line: row.line, column, focus: true });
    const revealed = await settledFocus(true);
    /** A concealed range that still covers `offset` — i.e. this text is still hidden. */
    const hiddenAt = (state: PreviewPayload, offset: number): ConcealedRow | undefined =>
      state.concealed.items.find((item) => item.from <= offset && offset < item.to);

    check(
      `the construct under the caret (line ${row.line}) is revealed while focused`,
      hiddenAt(revealed, revealed.cursor.head) === undefined,
      `still concealed: ${JSON.stringify(hiddenAt(revealed, revealed.cursor.head))}`,
    );
    check(
      "caret carries a reveal mark",
      revealed.cursor.marks.length > 0,
      `cursor.marks was empty at line ${row.line}`,
    );
    check(
      "concealed count dropped",
      revealed.counts.concealed < baseline.counts.concealed,
      `before ${baseline.counts.concealed}, after ${revealed.counts.concealed}`,
    );
    check(
      "reveal introduced no overlaps",
      revealed.overlaps.length === 0,
      JSON.stringify(revealed.overlaps),
    );

    // 4. Blurred, the same range conceals again with the caret still in it.
    await api.call("editor_select", { path, line: row.line, column, focus: false });
    const blurred = await settledFocus(false);
    check(
      `the construct under the caret is concealed again while blurred`,
      hiddenAt(blurred, blurred.cursor.head) !== undefined,
      `no concealed range covers offset ${blurred.cursor.head}`,
    );
    check(
      "caret stayed on the concealed line",
      blurred.cursor.line === row.line,
      `caret on line ${blurred.cursor.line}, expected ${row.line}`,
    );
  }

  // 5. The reveal must not move the page: measured through CM's own measure cycle.
  const reflow = await api.call<ReflowPayload>("preview_reflow", { path });
  check(
    "revealing reflows no height",
    reflow.reflowed === false,
    `contentHeightDelta ${reflow.contentHeightDelta}px, caretHeightDelta ${String(reflow.caretHeightDelta)}px`,
  );

  // 6. Leave the caret where it was found, and close the tab this run opened;
  //    the pane stays blurred.
  if (restored) {
    await api.call("editor_select", { path, line: restored.line, column: restored.column });
  }
  if (openedHere) await api.call("tab_close", { path });
  process.exitCode = report("editor.reveal", Date.now() - started);
}
