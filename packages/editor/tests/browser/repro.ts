/**
 * Headless-Chromium repro harness for the live-mode `</>` code-toggle scroll
 * jump (block widgets: table / DQL / tasks / embed).
 *
 * Mounts the real editor stack (`createEditorExtensions`) in a fixed-size
 * pane, scrolls to a placement, clicks the toggle button via a real
 * `mousedown` event, and reports scroll/geometry deltas as JSON written into
 * `#repro-result`. Run with:
 *
 *   bun build tests/browser/repro.ts --outdir tests/browser/dist --target browser --format esm
 *   chromium --headless=new --no-sandbox --virtual-time-budget=8000 \
 *            --dump-dom http://localhost:PORT/index.html
 *
 * The dump-dom output must be piped through the JSON extractor
 * (`scan.ts`), which pulls `#repro-result` out of the serialized DOM.
 *
 * Accepted behavior (see `createCodeToggleButton`'s `preserveAnchor` note):
 * top / mid / midTopGap placements glue the fold to its pre-click anchor
 * (dScrollTop ~ 0). A `bottomLast` collapse runs into the browser's native
 * scrollTop clamp — the doc bottom is pinned by CM's scrolled-to-bottom
 * anchoring, so the fold-top reflows; that is standard CM/Obsidian behavior
 * and is not solvable by scroll-anchor math (no scroll room below the fold).
 */
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  createEditorExtensions,
  type EditorConfig,
  type QueryResult,
  type TypedValue,
} from "../../src/index";

// chromium's `--virtual-time-budget` never drives real animation frames
// (observed: rAF fires exactly once). CodeMirror's measure loop and this
// harness's `nextFrames` are rAF-driven, so redirect rAF through `setTimeout`
// — timers advance virtual time, frames still land, CM still settles.
window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
  return window.setTimeout(
    () => cb(performance.now()) as unknown as void,
    16,
  ) as unknown as number;
}) as typeof requestAnimationFrame;
window.cancelAnimationFrame = ((id: number) => {
  window.clearTimeout(id as unknown as number);
}) as typeof cancelAnimationFrame;

/** A single matrix case: widget kind × scroll placement. */
export interface ReproCase {
  id: string;
  kind: "table" | "dql" | "tasks" | "embed";
  placement: "top" | "mid" | "midTopGap" | "bottomLast" | "bottomWithTail";
}

export interface CaseMeasure {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  scrollerClientH: number;
  scrollerScrollH: number;
  scrollerOverflowY: string;
  editorClientH: number;
  viewportFrom: number;
  viewportTo: number;
  blockTopY: number | null;
  blockBottomY: number | null;
  refBelowY: number | null;
  hasButton: boolean;
  selectionHead: number;
}

export interface ReproResult {
  ok: boolean;
  error?: string;
  collapsed: boolean;
  caretAtBlockStart: boolean;
  before: CaseMeasure;
  after: CaseMeasure;
  dScrollTop: number;
  dRefBelow: number | null;
  clampAfter: boolean;
  shrink: number | null;
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const PARA =
  "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod " +
  "tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, " +
  "quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo " +
  "consequat.\n\n";

const filler = (n: number): string => PARA.repeat(n);

const TABLE_SRC =
  "| Name | Location | Est. | Type | Meta |\n" +
  "| ---- | -------- | ---- | ---- | ---- |\n" +
  Array.from(
    { length: 40 },
    (_, i) => `| Item ${i} | Loc ${i} | ${i * 3} | Type ${i % 4} | Meta ${i} |\n`,
  ).join("");

const DQL_SRC =
  "```dql\n" +
  "TABLE file.name, folder, size, modified\n" +
  'WHERE file.folder = "notes"\n' +
  "SORT file.mtime desc\n" +
  "```\n";

const TASKS_SRC =
  "```tasks\n" +
  "due before: 2026-12-31\n" +
  "status: todo\n" +
  "sort by due\n" +
  "```\n";

const EMBED_SRC = "![[tall.pdf]]\n";

interface BuiltDoc {
  doc: string;
  from: number;
  to: number;
  refBelow: number | null;
  blockStart: string;
}

function buildDoc(
  kind: ReproCase["kind"],
  placement: ReproCase["placement"],
): BuiltDoc {
  const above =
    placement === "top" ? "" : filler(placement === "midTopGap" ? 14 : 15);
  const tail = placement === "bottomLast" ? 0 : placement === "top" ? 20 : 15;
  let block = "";
  switch (kind) {
    case "table":
      block = TABLE_SRC;
      break;
    case "dql":
      block = DQL_SRC;
      break;
    case "tasks":
      block = TASKS_SRC;
      break;
    case "embed":
      block = EMBED_SRC;
      break;
  }
  const below = filler(tail);

  // Locate the block inside the built text: `from` = start of the block's
  // first line, `to` = the newline terminator after the block's last line
  // (both widgets and raw-mode ranges cover exactly those lines).
  const from = above.length;
  const to = above.length + block.length;

  const refBelow =
    below.length > 0 ? above.length + block.length + 2 : null;

  return { doc: above + block + below, from, to, refBelow, blockStart: block };
}

function tableResult(): QueryResult {
  const rows: TypedValue[][] = Array.from({ length: 40 }, (_, i) => [
    { type: "link", name: `Note ${i}`, path: `notes/note-${i}.md` },
    { type: "text", value: `folder-${i % 5}` },
    { type: "number", value: i * 128 },
    { type: "date", value: "2026-09-12" },
  ]);
  return {
    columns: [
      { name: "File", type: "link" },
      { name: "Folder", type: "text" },
      { name: "Size", type: "number" },
      { name: "Modified", type: "date" },
    ],
    rows,
    total: 40,
  };
}

function tasksResult(): QueryResult {
  const rows: TypedValue[][] = Array.from({ length: 40 }, (_, i) => [
    { type: "link", name: `note-${i}.md`, path: `notes/note-${i}.md` },
    { type: "text", value: `Write up milestone ${i} for the vault` },
    { type: "text", value: "todo" },
    { type: "text", value: i % 3 === 0 ? "high" : "none" },
    { type: "date", value: "2026-12-31" },
    { type: "null" },
    { type: "list", items: [{ type: "text", value: "release" }] },
    { type: "number", value: 10 - (i % 10) },
    { type: "text", value: `notes/note-${i}.md` },
    { type: "number", value: i + 1 },
  ]);
  return {
    columns: [
      { name: "File", type: "link" },
      { name: "Task", type: "text" },
      { name: "Status", type: "text" },
      { name: "Priority", type: "text" },
      { name: "Due", type: "date" },
      { name: "Scheduled", type: "date" },
      { name: "Tags", type: "list" },
      { name: "Urgency", type: "number" },
      { name: "Path", type: "text" },
      { name: "Line", type: "number" },
    ],
    rows,
    total: 40,
  };
}

const config: EditorConfig = {
  onFetchLinks: async () => [],
  onFetchTags: async () => [],
  onOpenLink: () => {},
  onOpenTag: () => {},
  parseFrontmatter: () => null,
  resolveAsset: (target) => (target === "tall.pdf" ? "about:blank" : null),
  runQuery: async () => tableResult(),
  runTasksQuery: async () => tasksResult(),
};

// ---------------------------------------------------------------------------
// Harness plumbing
// ---------------------------------------------------------------------------

function makeHost(root: HTMLElement): HTMLElement {
  root.innerHTML = "";
  const host = document.createElement("div");
  host.className = "editor-host";
  root.appendChild(host);
  return host;
}

function settle(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * DQL/tasks widgets render their real height asynchronously (loading stub →
 * full result), so `scrollHeight` moves under us and cold/warm cache runs
 * disagree on the fold's max. Wait until the loading stubs are gone AND the
 * height has been stable for several frames before reading geometry.
 */
async function waitHeightStable(view: EditorView, frames = 8): Promise<void> {
  for (let i = 0; i < 80; i++) {
    const loading = view.contentDOM.querySelector(
      ".cm-dql-loading, .cm-task-loading",
    );
    if (loading) {
      await settle(16);
      continue;
    }
    let last = -1;
    let stable = 0;
    for (let j = 0; j < 80; j++) {
      const h = view.scrollDOM.scrollHeight;
      if (h === last) {
        if (++stable >= frames) return;
      } else {
        stable = 0;
        last = h;
      }
      await settle(16);
      await nextFrames(2);
    }
    return;
  }
}

async function nextFrames(n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

function measure(
  view: EditorView,
  from: number,
  to: number,
  refBelow: number | null,
): CaseMeasure {
  const top = view.coordsAtPos(from);
  const bottom = view.coordsAtPos(to);
  const ref = refBelow === null ? null : view.coordsAtPos(refBelow);
  const scrollerStyle = getComputedStyle(view.scrollDOM);
  return {
    scrollTop: view.scrollDOM.scrollTop,
    scrollHeight: view.scrollDOM.scrollHeight,
    clientHeight: view.scrollDOM.clientHeight,
    scrollerClientH: view.scrollDOM.clientHeight,
    scrollerScrollH: view.scrollDOM.scrollHeight,
    scrollerOverflowY: scrollerStyle.overflowY,
    editorClientH: view.dom.clientHeight,
    viewportFrom: view.viewport.from,
    viewportTo: view.viewport.to,
    blockTopY: top ? top.top : null,
    blockBottomY: bottom ? bottom.top : null,
    refBelowY: ref ? ref.top : null,
    hasButton: view.contentDOM.querySelector(".cm-code-btn-toggle") !== null,
    selectionHead: view.state.selection.main.head,
  };
}

function setScroll(
  view: EditorView,
  placement: ReproCase["placement"],
  from: number,
): void {
  switch (placement) {
    case "top":
      view.scrollDOM.scrollTop = 0;
      break;
    case "mid":
      view.scrollDOM.scrollTop = view.lineBlockAt(from).top;
      break;
    case "midTopGap":
      view.scrollDOM.scrollTop = Math.max(0, view.lineBlockAt(from).top - 150);
      break;
    case "bottomLast":
      view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight;
      break;
    case "bottomWithTail":
      // Block sits above a filler tail; position its bottom at the fold
      // bottom so the block (and its toggle button) is the last thing visible
      // and the user still has scroll room below it.
      view.scrollDOM.scrollTop = Math.max(
        0,
        view.lineBlockAt(from).bottom - view.scrollDOM.clientHeight,
      );
      break;
  }
  // The browser fires the scroller `scroll` event on the next frame; CM's
  // scroll observer then requests a measure. Under the headless rAF shim we
  // can't rely on that chain, so force the measure explicitly.
  view.requestMeasure();
}

export async function runCase(
  c: ReproCase,
  root: HTMLElement,
): Promise<ReproResult | null> {
  const built = buildDoc(c.kind, c.placement);
  const host = makeHost(root);

  const view = new EditorView({
    parent: host,
    state: EditorState.create({
      doc: built.doc,
      // Caret starts outside the block (end of doc) — matching real usage:
      // the user is reading the block, caret elsewhere, then clicks `</>`.
      selection: { anchor: built.doc.length },
      extensions: [
        ...createEditorExtensions(config),
        // Deterministic pane geometry. The real app gives the editor a fixed
        // height via its layout; reproduce that here.
        EditorView.theme({
          "&": { height: "600px", width: "900px", display: "block" },
          ".cm-editor": { height: "100%" },
          ".cm-scroller": { height: "100%" },
        }),
      ] as Extension[],
    }),
  });

  try {
    // Give the initial parse/render + async DQL/tasks loads time to settle.
    await waitHeightStable(view);

    setScroll(view, c.placement, built.from);
    await waitHeightStable(view);
    await settle(120);

    const before = measure(view, built.from, built.to, built.refBelow);

    const btn = view.contentDOM.querySelector<HTMLButtonElement>(
      ".cm-code-btn-toggle",
    );
    if (!btn) {
      return {
        ok: false,
        error: `no .cm-code-btn-toggle found (button count=${view.contentDOM.querySelectorAll(".cm-code-btn-toggle").length}, tableCount=${view.contentDOM.querySelectorAll(".cm-table").length}, vp=${view.viewport.from}..${view.viewport.to}, lineCount=${view.contentDOM.querySelectorAll(".cm-line").length})`,
        collapsed: false,
        caretAtBlockStart: false,
        before,
        after: before,
        dScrollTop: 0,
        dRefBelow: null,
        clampAfter: false,
        shrink: null,
      };
    }

    btn.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true }),
    );

    await settle(120);
    await nextFrames(2);

    const after = measure(view, built.from, built.to, built.refBelow);

    const clampAfter = after.scrollTop + after.clientHeight > after.scrollHeight + 1;

    return {
      ok: true,
      collapsed: !btn.isConnected,
      caretAtBlockStart: after.selectionHead === built.from,
      before,
      after,
      dScrollTop: after.scrollTop - before.scrollTop,
      dRefBelow:
        before.refBelowY === null || after.refBelowY === null
          ? null
          : after.refBelowY - before.refBelowY,
      clampAfter,
      shrink:
        before.blockBottomY === null || before.blockTopY === null
          ? null
          : before.blockBottomY - before.blockTopY,
    };
  } catch (err) {
    return {
      ok: false,
      error: String(err),
      collapsed: false,
      caretAtBlockStart: false,
      before: measure(view, built.from, built.to, built.refBelow),
      after: measure(view, built.from, built.to, built.refBelow),
      dScrollTop: 0,
      dRefBelow: null,
      clampAfter: false,
      shrink: null,
    };
  } finally {
    view.destroy();
  }
}

export const ALL_CASES: ReproCase[] = [
  { id: "table-top", kind: "table", placement: "top" },
  { id: "table-mid", kind: "table", placement: "mid" },
  { id: "table-midTopGap", kind: "table", placement: "midTopGap" },
  { id: "table-bottomLast", kind: "table", placement: "bottomLast" },
  { id: "table-bottomWithTail", kind: "table", placement: "bottomWithTail" },
  { id: "dql-top", kind: "dql", placement: "top" },
  { id: "dql-mid", kind: "dql", placement: "mid" },
  { id: "dql-midTopGap", kind: "dql", placement: "midTopGap" },
  { id: "dql-bottomLast", kind: "dql", placement: "bottomLast" },
  { id: "dql-bottomWithTail", kind: "dql", placement: "bottomWithTail" },
  { id: "tasks-top", kind: "tasks", placement: "top" },
  { id: "tasks-mid", kind: "tasks", placement: "mid" },
  { id: "tasks-midTopGap", kind: "tasks", placement: "midTopGap" },
  { id: "tasks-bottomLast", kind: "tasks", placement: "bottomLast" },
  { id: "tasks-bottomWithTail", kind: "tasks", placement: "bottomWithTail" },
  { id: "embed-top", kind: "embed", placement: "top" },
  { id: "embed-mid", kind: "embed", placement: "mid" },
  { id: "embed-midTopGap", kind: "embed", placement: "midTopGap" },
  { id: "embed-bottomLast", kind: "embed", placement: "bottomLast" },
  { id: "embed-bottomWithTail", kind: "embed", placement: "bottomWithTail" },
];

// ---------------------------------------------------------------------------
// Entry: run every case and publish JSON for chromium's --dump-dom snapshot.
// ---------------------------------------------------------------------------

const root = document.getElementById("host") as HTMLElement;

const attrCases = (document.documentElement.getAttribute("data-case") ?? "")
  .split(",")
  .filter(Boolean);
const queryCases = new URLSearchParams(location.search)
  .get("case")
  ?.split(",")
  .filter(Boolean) ?? [];
const envCase = attrCases.length > 0 ? attrCases : queryCases;

const marker = (m: string) => {
  try {
    console.log(`[basalt-repro] ${m}`);
    const el = document.createElement("div");
    el.className = "repro-marker";
    el.textContent = m;
    document.body.appendChild(el);
  } catch {
    /* last resort: nothing we can do */
  }
};

window.addEventListener("error", (e) => marker(`global-error ${e.message}`));
window.addEventListener("unhandledrejection", (e) =>
  marker(`unhandled-rejection ${String(e.reason)}`),
);

const selected =
  envCase.length > 0
    ? ALL_CASES.filter((c) => envCase.includes(c.id))
    : ALL_CASES;

marker(`start ${selected.length} cases`);

// Pre-warm the async widget caches (queryCache / taskCache) with a discarded
// per-kind run so every real case — single or matrix — renders the full
// widget synchronously. Without this, a cold cache leaves the fold positioned
// against a mid-render height for `bottomLast`, making single-case runs
// disagree with the warm matrix.
for (const kind of ["table", "dql", "tasks", "embed"] as const) {
  await runCase({ id: `warmup-${kind}`, kind, placement: "top" }, root);
}

const out: Record<string, ReproResult | null> = {};
for (const c of selected) {
  marker(`case ${c.id}`);
  out[c.id] = await runCase(c, root);
  document.title = `basalt-repro ${Object.keys(out).length}/${selected.length}`;
}

marker(`done ${selected.length} cases`);
const pre = document.createElement("pre");
pre.id = "repro-result";
pre.textContent = JSON.stringify(out, null, 0);
document.body.appendChild(pre);
marker("result-committed");