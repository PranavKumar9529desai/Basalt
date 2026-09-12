/**
 * Unified-emitter scenario for ```tasks (ADR-029 single renderer): live
 * preview and reading mode render through ONE emitter
 * (task-query-html.ts), so appearance parity is by construction; live
 * additionally mounts the interactive surface (button checkboxes, native
 * toolbar, row menus) bound by bindTaskQueryInteractions().
 *
 * Asserts:
 *   1. geometry  — reading ≡ live row layout; checkbox center vs desc text
 *                  center within tolerance (the alignment regression).
 *   2. surface   — live: button checkboxes + non-empty toolbar + row menus;
 *                  reading: span checkboxes + no toolbar + no menus.
 *   3. toggle    — live checkbox click → .cm-task-checkbox--pending +
 *                  disabled → onToggleTask IPC resolve flips data-status.
 *   4. toolbar   — sort popover item rewrites the ```tasks body via an
 *                  undoable dispatch (doc text updates, widget rebuilds).
 *
 * Run: ENTRY=task-align HTML=task-align.html ./tests/browser/run.sh
 */
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import {
  createEditorExtensions,
  type EditorConfig,
  type QueryResult,
  renderModeReading,
} from "../../src/index";

// ── rAF shim (same as repro.ts) ──────────────────────────────────────

window.requestAnimationFrame = ((cb: FrameRequestCallback) => {
  return window.setTimeout(() => cb(performance.now()), 0);
}) as typeof requestAnimationFrame;
window.cancelAnimationFrame = ((id: number) => {
  window.clearTimeout(id as unknown as number);
}) as unknown as typeof cancelAnimationFrame;

// ── Stub data ────────────────────────────────────────────────────────

const TASKS_DOC =
  "```tasks\n" +
  "sort by priority\n" +
  "```\n";

const tasksResult: QueryResult = {
  columns: [],
  total: 3,
  rows: [
    [
      { type: "link", name: "Groceries", path: "inbox/tasks.md" },
      { type: "text", value: "Buy groceries for the week" },
      { type: "text", value: "todo" },
      { type: "text", value: "medium" },
      { type: "null" },
      { type: "null" },
      { type: "list", items: [{ type: "text", value: "chore" }] },
      { type: "number", value: 5 },
      { type: "text", value: "inbox/tasks.md" },
      { type: "number", value: 1 },
      { type: "null" },
      { type: "null" },
      { type: "null" },
    ],
    [
      { type: "link", name: "ADR-048", path: "docs/adr-048.md" },
      { type: "text", value: "Write ADR-048 for task management" },
      { type: "text", value: "done" },
      { type: "text", value: "low" },
      { type: "null" },
      { type: "null" },
      { type: "list", items: [{ type: "text", value: "docs" }] },
      { type: "number", value: 9 },
      { type: "text", value: "docs/adr-048.md" },
      { type: "number", value: 1 },
      { type: "null" },
      { type: "null" },
      { type: "null" },
    ],
    [
      { type: "link", name: "Auth", path: "src/auth.ts" },
      { type: "text", value: "Fix the login session timeout bug" },
      { type: "text", value: "in_progress" },
      { type: "text", value: "high" },
      { type: "null" },
      { type: "null" },
      { type: "list", items: [{ type: "text", value: "bugfix" }] },
      { type: "number", value: 7 },
      { type: "text", value: "src/auth.ts" },
      { type: "number", value: 1 },
      { type: "null" },
      { type: "null" },
      { type: "null" },
    ],
  ],
};
// Sorting-aware fake engine: responds to the query's sort field so a
// toolbar filter change is visible in the rendered rows.
const sortedRows = tasksResult.rows;
const engineFor = (
  query: { sorts: Array<{ field: string }> },
): QueryResult => {
  if (query.sorts[0]?.field === "status") {
    return {
      columns: [],
      total: 3,
      rows: [sortedRows[1], sortedRows[2], sortedRows[0]],
    };
  }
  return tasksResult;
};
const baseConfig: EditorConfig = {
  onFetchLinks: async () => [],
  onFetchTags: async () => [],
  onOpenLink: () => {},
  onOpenTag: () => {},
  parseFrontmatter: () => null,
  resolveAsset: () => null,
  runQuery: async () => ({ total: 0, rows: [], columns: [] } satisfies QueryResult),
  runTasksQuery: async (query) => engineFor(query),
};

// Live: interactive surface (buttons + toolbar + row menus) + toggle IPC stub
// that resolves with the new status after a beat (mirrors toggle_task).
const config: EditorConfig = {
  ...baseConfig,
  onToggleTask: async () => {
    await new Promise((r) => setTimeout(r, 30));
    return "done";
  },
  onEditTask: () => {},
};

// ── Helpers ──────────────────────────────────────────────────────────

function settle(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitHeightStable(
  view: EditorView,
  frames = 12,
): Promise<void> {
  for (let i = 0; i < frames; i++) {
    const before = view.contentDOM.getBoundingClientRect().height;
    await settle(16);
    const after = view.contentDOM.getBoundingClientRect().height;
    if (Math.abs(before - after) < 1 && view.contentDOM.querySelector(".cm-task-list")) {
      return;
    }
  }
}

interface StyleSnapshot {
  marginTop: string;
  width: string;
  height: string;
  relTop: number;
  relCenter: number;
}

function snapshot(
  host: HTMLElement,
  selector: string,
  parentRect?: DOMRect,
): StyleSnapshot | null {
  const el = host.querySelector<HTMLElement>(selector);
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  return {
    marginTop: cs.marginTop,
    width: Math.round(rect.width * 10) / 10 + "px",
    height: Math.round(rect.height * 10) / 10 + "px",
    relTop: Math.round((rect.top - (parentRect?.top ?? 0)) * 10) / 10,
    relCenter:
      Math.round(
        (rect.top + rect.height / 2 - (parentRect?.top ?? 0)) * 10,
      ) / 10,
  };
}

// ── Mount editors ────────────────────────────────────────────────────

const body = document.body;
body.innerHTML = `
  <div style="display:flex;gap:2rem;padding:1rem;background:#0f172a;color:#e2e8f0;font:12px/1.5 system-ui,sans-serif">
    <div>
      <h3 style="margin:0 0 4px;color:#38bdf8">LIVE (interactive)</h3>
      <div id="live-host" style="width:900px;height:500px;overflow:hidden;border:1px solid #334155;border-radius:4px"></div>
    </div>
    <div>
      <h3 style="margin:0 0 4px;color:#f97316">READING (static)</h3>
      <div id="reading-host" style="width:900px;height:500px;overflow:hidden;border:1px solid #334155;border-radius:4px"></div>
    </div>
  </div>
`;

const liveHost = document.getElementById("live-host")!;
const readingHost = document.getElementById("reading-host")!;

const hostTheme = EditorView.theme({
  "&": { height: "100%", width: "100%", display: "block" },
  ".cm-editor": { height: "100%" },
  ".cm-scroller": { height: "100%" },
});

const viewLive = new EditorView({
  parent: liveHost,
  state: EditorState.create({
    doc: TASKS_DOC,
    selection: { anchor: TASKS_DOC.length },
    extensions: [
      ...createEditorExtensions(config),
      hostTheme,
    ] as Extension[],
  }),
});

const viewReading = new EditorView({
  parent: readingHost,
  state: EditorState.create({
    doc: TASKS_DOC,
    selection: { anchor: TASKS_DOC.length },
    extensions: [
      ...createEditorExtensions(baseConfig),
      renderModeReading,
      hostTheme,
    ] as Extension[],
  }),
});

// ── Scenario ─────────────────────────────────────────────────────────

const report: Record<
  string,
  { ok: boolean; error?: string; [k: string]: unknown }
> = {};

try {
  await waitHeightStable(viewLive);
  await waitHeightStable(viewReading);
  await settle(150);

  // 1. Geometry — one emitter → identical layout; checkbox vs desc centers.
  const geometry = (host: HTMLElement) => {
    const firstItem =
      host.querySelector<HTMLElement>(".cm-task-item")!;
    const item = firstItem.getBoundingClientRect();
    const checkbox = snapshot(host, ".cm-task-item .cm-task-checkbox", item);
    const desc = snapshot(host, ".cm-task-item .cm-task-desc", item);
    return {
      itemHeight: Math.round(item.height * 10) / 10,
      checkboxCenter: checkbox?.relCenter ?? null,
      descCenter: desc?.relCenter ?? null,
      offset: checkbox && desc
        ? Math.round((checkbox.relCenter - desc.relCenter) * 10) / 10
        : null,
    };
  };
  const liveGeo = geometry(liveHost);
  const readingGeo = geometry(readingHost);
  const alignmentOk =
    liveGeo.offset !== null &&
    readingGeo.offset !== null &&
    Math.abs(liveGeo.offset) <= 2.5 &&
    Math.abs(readingGeo.offset) <= 2.5;
  const parityOk =
    Math.abs((liveGeo.itemHeight ?? -1) - (readingGeo.itemHeight ?? -2)) <= 0.5 &&
    Math.abs((liveGeo.checkboxCenter ?? -1) - (readingGeo.checkboxCenter ?? -2)) <= 0.5;
  report.geometry = {
    ok: alignmentOk && parityOk,
    error: alignmentOk && parityOk ? undefined : `live=${JSON.stringify(liveGeo)} reading=${JSON.stringify(readingGeo)}`,
    detail: `live=${JSON.stringify(liveGeo)} reading=${JSON.stringify(readingGeo)}`,
  };

  // 2. Surface split — interactive vs static, same emitter.
  const liveButtons = liveHost.querySelectorAll("button.cm-task-checkbox[data-tq-toggle]").length;
  const liveToolbarKids = liveHost.querySelectorAll(".cm-task-toolbar > *").length;
  const liveMenus = liveHost.querySelectorAll(".cm-task-row-menu").length;
  const readingButtons = readingHost.querySelectorAll("button.cm-task-checkbox").length;
  const readingSpans = readingHost.querySelectorAll("span.cm-task-checkbox").length;
  const readingMenus = readingHost.querySelectorAll(".cm-task-row-menu").length;
  const surfaceOk =
    liveButtons === 3 && liveToolbarKids >= 2 && liveMenus === 3 &&
    readingButtons === 0 && readingSpans === 3 && readingMenus === 0;
  report.surface = {
    ok: surfaceOk,
    error: surfaceOk ? undefined : `live{btns=${liveButtons},toolbarKids=${liveToolbarKids},menus=${liveMenus}} reading{btns=${readingButtons},spans=${readingSpans},menus=${readingMenus}}`,
    live: { buttons: liveButtons, toolbarKids: liveToolbarKids, menus: liveMenus },
    reading: { buttons: readingButtons, spans: readingSpans, menus: readingMenus },
  };

  // 3. Toggle — click → pending → authoritative data-status flip.
  const checkbox = liveHost.querySelector<HTMLButtonElement>(
    "button.cm-task-checkbox[data-tq-toggle]",
  )!;
  checkbox.click();
  const pendingNow =
    checkbox.classList.contains("cm-task-checkbox--pending") &&
    checkbox.disabled === true;
  await settle(80);
  const statusAfter = checkbox.getAttribute("data-status");
  const pendingGone =
    !checkbox.classList.contains("cm-task-checkbox--pending") &&
    checkbox.disabled === false;
  const toggleOk = pendingNow && statusAfter === "done" && pendingGone;
  report.toggle = {
    ok: toggleOk,
    error: toggleOk ? undefined : `pendingNow=${pendingNow} statusAfter=${statusAfter} pendingGone=${pendingGone}`,
  };

  // 4. Toolbar — sort change rewrites the ```tasks body (undoable dispatch).
  const sortItem = liveHost.querySelector<HTMLButtonElement>(
    ".cm-task-toolbar [data-tq-sort='status']",
  )!;
  sortItem.click();
  await settle(150); // doc change → decoration rebuild → refetch
  const doc = viewLive.state.doc.toString();
  const toolbarOk =
    doc.includes("sort by status") &&
    liveHost.querySelectorAll("button.cm-task-checkbox[data-tq-toggle]").length === 3 &&
    viewLive.state.doc.toString().includes("```tasks");
  report.toolbar = {
    ok: toolbarOk,
    error: toolbarOk ? undefined : `doc=${JSON.stringify(doc)}`,
    doc,
  };
  // 4b. Filter reflect — the doc rewrite must reach the rendered widget rows
  // in place (new engine rows for sort by status), not only after remount.
  const firstDesc = liveHost
    .querySelector<HTMLElement>(".cm-task-item .cm-task-desc")
    ?.textContent ?? "";
  const filterReflectOk = firstDesc.includes("ADR-048"); // rows[1] = done
  report.filterReflect = {
    ok: filterReflectOk,
    error: filterReflectOk
      ? undefined
      : JSON.stringify({ firstDesc, doc: viewLive.state.doc.toString() }),
    detail: `firstDesc=${JSON.stringify(firstDesc)}`,
  };
} catch (err) {
  report.scenario = { ok: false, error: String(err) };
}

const pre = document.createElement("pre");
pre.id = "repro-result";
pre.textContent = JSON.stringify(report);
document.body.appendChild(pre);

viewLive.destroy();
viewReading.destroy();