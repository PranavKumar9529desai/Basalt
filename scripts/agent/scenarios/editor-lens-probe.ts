/**
 * `editor.lens` — probe the Lens instrument against the running app.
 *
 * One connection, one verdict. Asserts the shared snapshot is readable through
 * the named tools after a real keystroke: rebuild counters, named structural
 * flags and diagnostic phase spans. It never asserts elapsed time — the cost
 * gate lives in the benchmark harness, not in a probe.
 *
 *   bun run agent:run scripts/agent/scenarios/editor-lens-probe.ts [--note path.md]
 *
 * Reach is checked, not assumed: a note with no editor, or a recorder that
 * cannot arm, fails instead of passing vacuously.
 */
import { arg } from "../args";
import { check, report, waitFor } from "../checks";
import { session } from "../session";

interface EditorPayload {
  path: string | null;
  hasEditor: boolean;
  cursor: { line: number; column: number } | null;
}

interface TabListPayload {
  items: { path: string }[];
  total: number;
  truncated: boolean;
}

interface LensRebuildPayload {
  builds: number;
  nodesVisited: number;
  docBytesVisited: number;
  ranges: number;
  widgetRanges: number;
  domReuse: number | null;
  eqHitRate: number | null;
}

interface PhaseSpanPayload {
  phase: string;
  label: string;
  frame: number;
  ms: number;
  site?: string;
  count?: number;
}

interface LensStatePayload {
  attached: boolean;
  totals: { docChanges: number; frames: number; [key: string]: number };
  rebuild: LensRebuildPayload;
  perKeystroke?: {
    keystrokes: number;
    buildsPerKey: number;
    rangesPerKey: number;
    docBytesPerKey: number;
  };
  measureSites: Record<string, number>;
  phaseSpans: PhaseSpanPayload[];
  flags: string[];
  specs?: unknown[];
}

interface ClampedList<T> {
  items: T[];
  total: number;
  truncated: boolean;
}

interface LensWidgetsPayload {
  attached: boolean;
  specs: ClampedList<unknown>;
  flags: string[];
  phaseSpans: PhaseSpanPayload[];
  recentEvents: ClampedList<unknown>;
}

const PHASES = new Set(["preview-build", "preview-window", "widget-dom", "measure"]);
const NAMED_FLAGS = /full-document-walk|range-churn|dom-churn/;

const started = Date.now();
const api = await session();

const before = await api.call<EditorPayload>("editor_state");
const path = arg("note") ?? before.path;
if (!path) {
  throw new Error("editor.lens: no active note — pass --note <vault-relative path>");
}

// `note_open` accepts any string, so verify the path against the index first.
const stem = path.endsWith(".md") ? path.slice(0, -3) : path;
const matches = await api.call<TabListPayload>("search", { query: stem, limit: 20 });
check(
  "note exists in the vault",
  matches.items.some((item) => item.path === path),
  path,
);

await api.call("note_open", { path });
const editor = await waitFor(
  "editor mounted",
  () => api.call<EditorPayload>("editor_state"),
  (state) => state.path === path && state.hasEditor,
);
check("note editor mounted", editor.path === path && editor.hasEditor, path);

const armed = await api.call<{ attached: boolean }>("lens_arm", { on: true });
check("Lens armed on the live view", armed.attached === true, JSON.stringify(armed));

const caret = editor.cursor ?? { line: 1, column: 1 };
await api.call("editor_select", { path, line: caret.line, column: caret.column, focus: true });
// `editor_move` dispatches a keydown through the editor keymap. `Space` has no
// binding and inserts nothing; `Enter` is a bound edit, so the frame carries a
// real document change for Lens to record.
await api.call("editor_move", { path, key: "Enter" });

const state = await waitFor(
  "Lens observed a rebuilt window",
  () => api.call<LensStatePayload>("lens_state"),
  (snapshot) => snapshot.attached && (snapshot.rebuild?.builds ?? 0) > 0,
);

check("lens_state is attached", state.attached === true, JSON.stringify({ attached: state.attached }));
check("real keystroke produced a document change", state.totals.docChanges > 0, JSON.stringify(state.totals));

const rebuild = state.rebuild;
const numeric = (value: number) => Number.isFinite(value);
check(
  "rebuild block reports window-scoped work",
  !!rebuild &&
    numeric(rebuild.builds) &&
    rebuild.builds > 0 &&
    numeric(rebuild.nodesVisited) &&
    rebuild.nodesVisited >= 0 &&
    numeric(rebuild.docBytesVisited) &&
    rebuild.docBytesVisited >= 0 &&
    numeric(rebuild.ranges) &&
    rebuild.ranges >= 0 &&
    numeric(rebuild.widgetRanges) &&
    rebuild.widgetRanges >= 0 &&
    (rebuild.domReuse === null || numeric(rebuild.domReuse)) &&
    (rebuild.eqHitRate === null || numeric(rebuild.eqHitRate)),
  JSON.stringify(rebuild),
);

const perKey = state.perKeystroke;
check(
  "lens_state reports rebuild counts, ranges and doc bytes per keystroke",
  !!perKey &&
    numeric(perKey.keystrokes) &&
    perKey.keystrokes > 0 &&
    perKey.keystrokes === state.totals.docChanges &&
    numeric(perKey.buildsPerKey) &&
    perKey.buildsPerKey > 0 &&
    numeric(perKey.rangesPerKey) &&
    perKey.rangesPerKey >= 0 &&
    numeric(perKey.docBytesPerKey) &&
    perKey.docBytesPerKey >= 0 &&
    Math.abs(perKey.buildsPerKey - rebuild.builds / perKey.keystrokes) < 0.01 &&
    Math.abs(perKey.rangesPerKey - rebuild.ranges / perKey.keystrokes) < 0.01 &&
    Math.abs(perKey.docBytesPerKey - rebuild.docBytesVisited / perKey.keystrokes) < 1,
  JSON.stringify(perKey),
);

check("named flags are strings carrying an observation", Array.isArray(state.flags), JSON.stringify(state.flags));
const flagged = state.flags.filter((flag) => NAMED_FLAGS.test(flag));
check(
  "any structural flag carries observed numbers",
  flagged.every((flag) => /\d/.test(flag)),
  JSON.stringify(flagged),
);

check("phase spans are present", Array.isArray(state.phaseSpans), JSON.stringify(state.phaseSpans?.length));
check(
  "phase spans are labelled diagnostics at owned seams",
  state.phaseSpans.every(
    (span) =>
      PHASES.has(span.phase) &&
      typeof span.label === "string" &&
      span.label.includes("diagnostic") &&
      numeric(span.ms) &&
      span.ms >= 0,
  ),
  JSON.stringify(state.phaseSpans),
);

const widgets = await api.call<LensWidgetsPayload>("lens_widgets", {});
check(
  "lens_widgets keeps per-spec lifecycle detail",
  widgets.attached === true &&
    Array.isArray(widgets.specs?.items) &&
    Number.isFinite(widgets.specs?.total),
  JSON.stringify({ total: widgets.specs?.total, items: widgets.specs?.items?.length }),
);
check(
  "widget tool reads the same flags and spans",
  Array.isArray(widgets.flags) && Array.isArray(widgets.phaseSpans) && !!widgets.recentEvents,
  JSON.stringify({ flags: widgets.flags.length, spans: widgets.phaseSpans.length }),
);

const disarmed = await api.call<{ attached: boolean }>("lens_arm", { on: false });
check("Lens detached", disarmed.attached === false, JSON.stringify(disarmed));

const structuralNames = [
  ...new Set(flagged.map((flag) => flag.split(":")[0]?.trim()).filter(Boolean)),
];
const verdict =
  structuralNames.length > 0
    ? `editor.lens (${structuralNames.join(", ")})`
    : "editor.lens";
process.exitCode = report(verdict, Date.now() - started);
