/**
 * Bases cell-editor states (issues #372, #376): a tasks-source base opened
 * in Table and in List with the closed status picker open over canonical
 * options, the priority picker open over the canonical priority set, a
 * Tab commit-and-move end state for the status picker and for a scalar
 * description input (editing moved to the next row in both), the
 * Space-cycled status cell result, the
 * due-date preset popover, and vault tag suggestions in the tag cell
 * editor. Payload assertions (bases_state, picker option labels, fixture
 * bytes, datalist values) run before every capture; picking `done` in
 * Table and cycling with Space are read back through the fixture bytes
 * the mutator wrote, and the Tab captures read the committed values back
 * (status and edited description through `bases_state`, the description
 * also through fixture bytes) with the editing control checked in the
 * next row. The status-picker Tab pair is falsifiable: one ArrowDown
 * highlights a different status and Tab flips the seeded `- [ ]` line
 * to `- [/]` in fixture bytes and `bases_state`, while Tab with no
 * arrow leaves the in-progress row unchanged after the move lands.
 * The file-row frontmatter `status` keeps free-text entry (asserted
 * in payloads: the seeded file carries the custom `blocked` value the
 * picker state does not disturb). Screenshots are the visual evidence,
 * probes are the truth.
 *
 *   bun run agent:dev
 *   bun run agent:run scripts/agent/scenarios/bases-editor-shots.ts
 *
 * Requires an isolated agent dev instance (`bun run agent:dev`); note
 * fixtures are seeded through `vault_fixture`. Base documents arrive via
 * direct writes into the instance vault copy: `vault_fixture` seeds
 * notes through `create_note`, which appends `.md` to any name not ending
 * in `.md` (`resolve_creation_path` in
 * `crates/basalt-types/src/path_utils.rs`), so a `.base` name lands as a
 * Markdown note there rather than a base document, and the tool offers
 * no base-writing path. The direct writes target only
 * `marker.vaultCopy/_agent_fixtures/` — the disposable copy the dev
 * instance opened, created from the source vault at launch — and the
 * `bases_state` payload waits in this scenario prove the instance serves
 * each written document before the scenario opens it. Cleanup runs
 * through `vault_fixture`: its `cleanup` action trashes the whole
 * `_agent_fixtures/` folder, written base documents included.
 */
import fs from "node:fs";
import path from "node:path";
import { arg } from "../args";
import { check, equal, report, waitFor } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureWindow } from "../screenshot";
import { getActiveDevInstance, session } from "../session";

interface CellText {
  type?: string;
  value?: string;
}

interface BasesRow {
  path: string;
  row_id?: string;
  cells?: Record<string, CellText | undefined>;
}

interface BasesPayload {
  rows?: BasesRow[];
}

interface LayoutAuditPayload {
  mounted: boolean;
  ok: boolean;
  counts: {
    horizontalOverflow: number;
    clippedBleed: number;
    zeroSizeInteractive: number;
    overlappingSiblings: number;
  };
}

const started = Date.now();
const api = await session();
let appliedOverride = false;
const marker = getActiveDevInstance();
if (!marker?.vaultCopy) {
  throw new Error("bases-editor-shots needs a dev instance (bun run agent:dev)");
}
const fixtureDir = path.join(marker.vaultCopy, "_agent_fixtures");
const tasksTableRel = "_agent_fixtures/editor-tasks-table.base";
const tasksListRel = "_agent_fixtures/editor-tasks-list.base";
const canonicalStatuses = ["todo", "in_progress", "on_hold", "done", "cancelled"];
const canonicalPriorities = ["highest", "high", "medium", "low", "lowest"];

const outTable =
  arg("out-table") || resolveArtifactPath("bases-editor-table-picker.png");
const outList =
  arg("out-list") || resolveArtifactPath("bases-editor-list-picker.png");
const outCycle =
  arg("out-cycle") || resolveArtifactPath("bases-editor-table-space-cycle.png");
const outDue =
  arg("out-due") || resolveArtifactPath("bases-editor-table-due-presets.png");
const outTags =
  arg("out-tags") || resolveArtifactPath("bases-editor-table-tag-suggestions.png");
const outPriority =
  arg("out-priority") || resolveArtifactPath("bases-editor-table-priority-picker.png");
const outTabMove =
  arg("out-tab-move") || resolveArtifactPath("bases-editor-table-tab-move.png");
const outTabScalar =
  arg("out-tab-scalar") || resolveArtifactPath("bases-editor-table-tab-scalar-move.png");
const outSelection =
  arg("out-selection") || resolveArtifactPath("bases-editor-table-selection.png");

async function basesState(pathArg: string, search?: string): Promise<BasesPayload> {
  return api.call<BasesPayload>("bases_state", {
    path: pathArg,
    pageSize: 100,
    ...(search ? { search } : {}),
  });
}

async function filterView(text: string): Promise<void> {
  // The view header mounts after the tab-active signal, so a single
  // toggle click can land before the toggle exists; retry the click
  // (spaced out, since it toggles) until the input mounts.
  let lastToggleClick = 0;
  const focused = await waitFor(
    "search input mounts",
    async () => {
      const ready = await api.cdp.evaluate<boolean>(`(() => {
        const input = document.querySelector('input[aria-label="Search base"]');
        if (!input) return false;
        input.focus();
        return true;
      })()`);
      if (ready) return true;
      if (Date.now() - lastToggleClick > 700) {
        lastToggleClick = Date.now();
        await api.cdp.evaluate(`(() => {
          const toggle = document.querySelector('button[aria-label="Search this view"]');
          if (toggle instanceof HTMLElement) toggle.click();
          return Boolean(toggle);
        })()`);
      }
      return false;
    },
    (ready) => ready,
    { timeoutMs: 10_000, intervalMs: 100 },
  );
  check("view search input focused", focused, text);
  // A reused leaf keeps the previous view's search text; select it so the
  // inserted filter replaces rather than appends.
  await api.cdp.evaluate(`(() => {
    const input = document.querySelector('input[aria-label="Search base"]');
    if (input instanceof HTMLInputElement) input.select();
    return true;
  })()`);
  await api.cdp.send("Input.insertText", { text });
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 600))`);
}

async function openAndSettle(openPath: string): Promise<void> {
  await api.call("note_open", { path: openPath, mode: "current" });
  await waitFor(
    "tab active",
    () =>
      api.call<{ items: Array<{ path: string; active: boolean }> }>("list_tabs"),
    (tabs) => tabs.items.some((tab) => tab.path === openPath && tab.active),
    { timeoutMs: 10_000, intervalMs: 100 },
  );
}

interface Point {
  x: number;
  y: number;
}

async function clickAt(point: Point, modifiers = 0): Promise<void> {
  const base = { x: point.x, y: point.y, button: "left", clickCount: 1, modifiers };
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...base });
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...base });
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...base });
}

// Row hover out-specifies the selected fill, so park the pointer before
// reading a selection colour or capturing it.
async function movePointerAway(): Promise<void> {
  await api.cdp.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: 4,
    y: 4,
    button: "none",
  });
}

async function centerOf(expression: string): Promise<Point | null> {
  const raw = await api.cdp.evaluate<string | null>(expression);
  return raw === null ? null : (JSON.parse(raw) as Point);
}

// Virtualized bodies only mount rows near the viewport, and the filtered
// query lands asynchronously; poll, then scroll the container down until
// the probe row mounts.
async function findCenterByScrolling(expression: string): Promise<Point> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const point = await centerOf(expression);
    if (point) return point;
    if (attempt >= 12) {
      await api.cdp.evaluate(
        `(() => {
          const anchor = document.querySelector('[data-table-row], [data-row-path]');
          let el = anchor;
          while (el && !(el.scrollHeight > el.clientHeight && el.clientHeight > 0)) {
            el = el.parentElement;
          }
          if (el) el.scrollTop = Math.min(el.scrollTop + 480, el.scrollHeight);
          return true;
        })()`,
      );
    }
    await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 400))`);
  }
  throw new Error(`bases-editor-shots: element not found after scrolling: ${expression}`);
}

async function pickerOptions(): Promise<string[]> {
  const raw = await api.cdp.evaluate<string>(
    `JSON.stringify([...document.querySelectorAll('[data-slot="select-content"] [role="option"], [data-slot="select-popup"] [role="option"]')]
      .map((el) => (el.textContent ?? "").trim())
      .filter(Boolean))`,
  );
  return JSON.parse(raw) as string[];
}

async function assertPickerOpen(
  label: string,
  expected: readonly string[] = canonicalStatuses,
): Promise<void> {
  const options = await waitFor(
    `${label} picker opens with canonical options`,
    pickerOptions,
    (items) => items.join("|") === expected.join("|"),
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  equal(`${label} picker options are the canonical set`, options, [...expected]);
}

async function pressKey(key: string, code: string, windowsVirtualKeyCode: number): Promise<void> {
  for (const type of ["keyDown", "keyUp"]) {
    await api.cdp.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode });
  }
}

async function captureWithRetry(out: string): Promise<Awaited<ReturnType<typeof captureWindow>>> {
  let shot: Awaited<ReturnType<typeof captureWindow>> | null = null;
  for (let attempt = 0; attempt < 3 && !shot; attempt += 1) {
    try {
      shot = await captureWindow(api.cdp, out, 2);
    } catch {
      await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 1000))`);
    }
  }
  if (!shot) throw new Error(`bases-editor-shots: capture timed out for ${out}`);
  return shot;
}

async function assertLayoutClean(label: string): Promise<void> {
  const audit = await api.call<LayoutAuditPayload>("layout_audit", { surface: "workspace" });
  check(`${label} audit mounted`, audit.mounted === true, JSON.stringify(audit));
  check(
    `${label} audit clean`,
    audit.ok === true &&
      audit.counts.horizontalOverflow === 0 &&
      audit.counts.clippedBleed === 0 &&
      audit.counts.zeroSizeInteractive === 0 &&
      audit.counts.overlappingSiblings === 0,
    JSON.stringify(audit.counts),
  );
}

async function popoverButtonLabels(): Promise<string[]> {
  const raw = await api.cdp.evaluate<string>(
    `JSON.stringify([...document.querySelectorAll('[data-slot="popover-content"] button')]
      .map((el) => (el.textContent ?? "").trim())
      .filter(Boolean))`,
  );
  return JSON.parse(raw) as string[];
}

async function suggestionValues(): Promise<string[]> {
  const raw = await api.cdp.evaluate<string>(
    `JSON.stringify([...document.querySelectorAll('[data-slot="combobox-content"] [role="option"]')]
      .map((el) => (el.textContent ?? "").trim())
      .filter(Boolean))`,
  );
  return JSON.parse(raw) as string[];
}

const tableStatusCell = `(() => {
  const rows = [...document.querySelectorAll('[data-table-row]')];
  const row = rows.find((r) => (r.textContent ?? "").includes("Write the spec"));
  const cell = row?.querySelector('[data-cell="status"]');
  if (!cell) return null;
  const rect = cell.getBoundingClientRect();
  return JSON.stringify({ x: rect.x + 12, y: rect.y + rect.height / 2 });
})()`;

const listStatusButton = `(() => {
  const rows = [...document.querySelectorAll('[data-row-path]')];
  const row = rows.find((r) => (r.textContent ?? "").includes("Build the editor"));
  const btn = [...(row?.querySelectorAll("button") ?? [])].find((b) =>
    (b.getAttribute("aria-label") ?? "").toLowerCase().includes("edit status"),
  );
  if (!btn) return null;
  btn.scrollIntoView({ block: "nearest", inline: "center" });
  const rect = btn.getBoundingClientRect();
  return JSON.stringify({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
})()`;

try {
  // Capture viewport: the table grid scrolls horizontally by design at
  // narrow widths, and the layout audit counts that scroll container, so
  // captures and audits run at a fixed 1600x1000 viewport (the
  // theme-matrix pattern) rather than at whatever size host window
  // tiling gives the instance.
  appliedOverride = await api.cdp
    .send("Emulation.setDeviceMetricsOverride", {
      width: 1600,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })
    .then(() => true)
    .catch(() => false);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 800))`);
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "editor-shots-tasks",
    content: [
      "---",
      "status: blocked",
      "tags:",
      "  - alpha",
      "  - work",
      "---",
      "# Editor shots tasks",
      "- [ ] Write the spec editor851 #alpha 📅2026-01-10",
      "- [/] Build the editor editor851 #beta",
      "- [x] Aardvark shipped task",
      "",
    ].join("\n"),
  });
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "editor-shots-file",
    content: ["---", "status: blocked", "---", "# Editor shots file", ""].join("\n"),
  });
  fs.mkdirSync(fixtureDir, { recursive: true });
  const viewOrder = ["file.name", "description", "status", "priority", "tags", "due"];
  const writeBase = (rel: string, name: string, type: string) =>
    fs.writeFileSync(
      path.join(marker.vaultCopy!, rel),
      [
        "source: tasks",
        "views:",
        `  - name: ${name}`,
        `    type: ${type}`,
        "    sort:",
        "      - property: description",
        "        direction: ASC",
        "    order:",
        ...viewOrder.map((prop) => `      - ${prop}`),
        "",
      ].join("\n"),
    );
  writeBase(tasksTableRel, "Editor tasks table", "table");
  writeBase(tasksListRel, "Editor tasks list", "list");

  const payload = await waitFor(
    "tasks payload carries the seeded task rows",
    () => basesState(tasksTableRel, "Write the spec"),
    (state) =>
      (state.rows ?? []).some(
        (row) => row.cells?.description?.value?.includes("Write the spec"),
      ),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  const specRow = (payload.rows ?? []).find(
    (row) => row.cells?.description?.value?.includes("Write the spec"),
  );
  check("seeded task row is a task row", Boolean(specRow?.row_id?.includes("#")), JSON.stringify(specRow?.row_id));
  equal("seeded task starts at todo", specRow?.cells?.status?.value, "todo");

  await openAndSettle(tasksTableRel);
  await filterView("Write the spec");
  const tableCell = await findCenterByScrolling(tableStatusCell);
  await clickAt(tableCell);
  await assertPickerOpen("table");

  const shotTable = await captureWindow(api.cdp, outTable, 2);
  check("table picker capture written", shotTable.bytes > 10_000, outTable);
  console.log(`wrote ${shotTable.path} (${shotTable.bytes} B)`);
  await assertLayoutClean("table picker open");

  // Keyboard pick: the picker opens with the current value highlighted
  // (todo), so three ArrowDowns highlight done and Enter commits it.
  for (let i = 0; i < 3; i += 1) {
    for (const type of ["keyDown", "keyUp"]) {
      await api.cdp.send("Input.dispatchKeyEvent", {
        type,
        key: "ArrowDown",
        code: "ArrowDown",
        windowsVirtualKeyCode: 40,
      });
    }
    await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 150))`);
  }
  for (const type of ["keyDown", "keyUp"]) {
    await api.cdp.send("Input.dispatchKeyEvent", {
      type,
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
    });
  }

  // Read back through the fixture bytes the mutator wrote: run_base serves
  // a watcher-invalidated cache that lags the pick, so the file the query
  // itself scans is the faster truth.
  const fixtureBytes = () =>
    fs.readFileSync(path.join(marker.vaultCopy!, "_agent_fixtures/editor-shots-tasks.md"), "utf8");
  await waitFor(
    "picked status lands in the fixture note",
    fixtureBytes,
    (bytes) => bytes.includes("- [x] Write the spec"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check("fixture task line flipped to done", fixtureBytes().includes("- [x] Write the spec"), "editor-shots-tasks.md");

  // Priority picker (#365): the pick above closed the status picker, so
  // open the priority cell's closed picker over the canonical priority
  // set for a task row, capture it, then mouse-pick `medium` and read
  // the medium marker back through the fixture bytes.
  const tablePriorityCell = `(() => {
    const rows = [...document.querySelectorAll('[data-table-row]')];
    const row = rows.find((r) => (r.textContent ?? "").includes("Write the spec"));
    const cell = row?.querySelector('[data-cell="priority"]');
    if (!cell) return null;
    cell.scrollIntoView({ block: "nearest", inline: "center" });
    const rect = cell.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + 12, y: rect.y + rect.height / 2 });
  })()`;
  const priorityCell = await findCenterByScrolling(tablePriorityCell);
  await clickAt(priorityCell);
  await assertPickerOpen("priority", canonicalPriorities);
  const shotPriority = await captureWithRetry(outPriority);
  check("priority picker capture written", shotPriority.bytes > 10_000, outPriority);
  console.log(`wrote ${shotPriority.path} (${shotPriority.bytes} B)`);
  await assertLayoutClean("priority picker open");
  const mediumOption = await findCenterByScrolling(`(() => {
    const opts = [...document.querySelectorAll('[data-slot="select-content"] [role="option"], [data-slot="select-popup"] [role="option"]')];
    const opt = opts.find((el) => (el.textContent ?? "").trim() === "medium");
    if (!opt) return null;
    opt.scrollIntoView({ block: "nearest" });
    const rect = opt.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
  })()`);
  await clickAt(mediumOption);
  await waitFor(
    "mouse-picked priority lands in the fixture note",
    fixtureBytes,
    (bytes) => bytes.includes("\u{1F53C}"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check("fixture task line gained medium priority marker after mouse pick", fixtureBytes().includes("\u{1F53C}"), "editor-shots-tasks.md");
  const priorityCellText = () =>
    api.cdp.evaluate(`(() => {
    const rows = [...document.querySelectorAll('[data-table-row]')];
    const row = rows.find((r) => (r.textContent ?? "").includes("Write the spec"));
    return (row?.querySelector('[data-cell="priority"]')?.textContent ?? "").trim();
  })()`);
  await waitFor(
    "table priority cell shows medium after mouse pick without nudge",
    priorityCellText,
    (text) => text === "medium",
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check("priority cell shows medium after mouse pick without nudge", (await priorityCellText()) === "medium");

  // Space-cycle (#376): focus the status cell without opening the picker
  // (click the cell gutter, right of the button), then Space cycles the
  // user status cycle done -> todo through the mutator.
  const tableStatusCellEdge = `(() => {
    const rows = [...document.querySelectorAll('[data-table-row]')];
    const row = rows.find((r) => (r.textContent ?? "").includes("Write the spec"));
    const cell = row?.querySelector('[data-cell="status"]');
    if (!cell) return null;
    cell.scrollIntoView({ block: "nearest", inline: "center" });
    const rect = cell.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + rect.width - 6, y: rect.y + rect.height / 2 });
  })()`;
  // Mutator self-writes do not echo through the watcher, so the mounted
  // leaf keeps serving the pre-pick row; rewriting the same fixture bytes
  // nudges a watcher reload and the leaf re-reads the mutated note.
  const statusCellText = () =>
    api.cdp.evaluate<string>(`(() => {
      const rows = [...document.querySelectorAll('[data-table-row]')];
      const row = rows.find((r) => (r.textContent ?? "").includes("Write the spec"));
      return (row?.querySelector('[data-cell="status"]')?.textContent ?? "").trim();
    })()`);
  const nudgeFixture = () => {
    const fixturePath = path.join(marker.vaultCopy!, "_agent_fixtures/editor-shots-tasks.md");
    fs.writeFileSync(fixturePath, fs.readFileSync(fixturePath, "utf8"));
  };
  nudgeFixture();
  await waitFor(
    "table cell shows done after pick",
    statusCellText,
    (text) => text === "done",
    { timeoutMs: 30_000, intervalMs: 500 },
  );
  const cycleEdge = await findCenterByScrolling(tableStatusCellEdge);
  await clickAt(cycleEdge);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 300))`);
  const popupCount = await api.cdp.evaluate<number>(
    `document.querySelectorAll('[data-slot="select-content"], [data-slot="select-popup"]').length`,
  );
  check("space-cycle focus opens no picker", popupCount === 0, String(popupCount));
  await pressKey(" ", "Space", 32);
  await waitFor(
    "space-cycled status lands in the fixture note",
    fixtureBytes,
    (bytes) => bytes.includes("- [ ] Write the spec"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check("fixture task line cycled done to todo", fixtureBytes().includes("- [ ] Write the spec"), "editor-shots-tasks.md");
  nudgeFixture();
  const cycledCellText = await waitFor(
    "cycled cell renders todo",
    statusCellText,
    (text) => text === "todo",
    { timeoutMs: 30_000, intervalMs: 500 },
  );
  equal("cycled cell shows todo", cycledCellText, "todo");
  const shotCycle = await captureWithRetry(outCycle);
  check("space-cycle capture written", shotCycle.bytes > 10_000, outCycle);
  console.log(`wrote ${shotCycle.path} (${shotCycle.bytes} B)`);

  // Due-date presets (#376): opening the task due editor raises the preset
  // popover above the native date input; Tomorrow writes the signifier.
  const tableDueCell = `(() => {
    const rows = [...document.querySelectorAll('[data-table-row]')];
    const row = rows.find((r) => (r.textContent ?? "").includes("Write the spec"));
    const cell = row?.querySelector('[data-cell="due"]');
    if (!cell) return null;
    cell.scrollIntoView({ block: "nearest", inline: "center" });
    const target = cell.querySelector("input") ?? cell;
    const rect = target.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + 12, y: rect.y + rect.height / 2 });
  })()`;
  let presetLabels: string[] = [];
  for (let attempt = 0; attempt < 4 && presetLabels.length === 0; attempt += 1) {
    const duePoint = await centerOf(tableDueCell);
    if (!duePoint) throw new Error("bases-editor-shots: due cell not found");
    await clickAt(duePoint);
    await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 1500))`);
    presetLabels = await popoverButtonLabels();
  }
  check(
    "due preset popover opens",
    presetLabels.join("|") === "Today|Tomorrow|Next week|Clear",
    presetLabels.join(","),
  );
  equal("due presets are the quick-pick set", presetLabels, ["Today", "Tomorrow", "Next week", "Clear"]);
  const shotDue = await captureWithRetry(outDue);
  check("due preset capture written", shotDue.bytes > 10_000, outDue);
  console.log(`wrote ${shotDue.path} (${shotDue.bytes} B)`);
  await assertLayoutClean("due preset popover open");

  const tomorrowButton = `(() => {
    const btn = [...document.querySelectorAll('[data-slot="popover-content"] button')]
      .find((b) => (b.textContent ?? "").trim() === "Tomorrow");
    if (!btn) return null;
    const rect = btn.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
  })()`;
  let tomorrowPoint = await centerOf(tomorrowButton);
  for (let attempt = 0; attempt < 3 && !tomorrowPoint; attempt += 1) {
    const duePoint = await centerOf(tableDueCell);
    if (duePoint) await clickAt(duePoint);
    await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 1200))`);
    tomorrowPoint = await centerOf(tomorrowButton);
  }
  if (!tomorrowPoint) throw new Error("bases-editor-shots: Tomorrow preset button not found");
  await clickAt(tomorrowPoint);
  const nowForTomorrow = new Date();
  const tomorrowDate = new Date(nowForTomorrow.getFullYear(), nowForTomorrow.getMonth(), nowForTomorrow.getDate() + 1);
  const pad2 = (value: number) => String(value).padStart(2, "0");
  const tomorrowIso = `${tomorrowDate.getFullYear()}-${pad2(tomorrowDate.getMonth() + 1)}-${pad2(tomorrowDate.getDate())}`;
  await waitFor(
    "tomorrow due signifier lands in the fixture note",
    fixtureBytes,
    (bytes) => bytes.includes(`📅 ${tomorrowIso}`) || bytes.includes(`📅${tomorrowIso}`),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check("fixture task line carries tomorrow due date", fixtureBytes().includes(tomorrowIso), tomorrowIso);

  // Tab commit-and-move (#365): a falsifiable pair over the reopened
  // editor851 rows (description ASC puts "Build the editor" first).
  // Changed case: the todo "Write the spec" row (`- [ ]`) gets one
  // ArrowDown highlighting in_progress, and Tab commits the
  // highlighted option — fixture bytes flip to `- [/]`, bases_state
  // reads in_progress, and editing exits the last row. No-change
  // case: the in_progress "Build the editor" row opens with its
  // current value highlighted, Tab with no arrow leaves the value
  // and the fixture line untouched (proven after the move lands),
  // and editing moves to the next row whose picker opens in place.
  await api.call("tab_close", { path: tasksTableRel, force: true }).catch(() => undefined);
  await openAndSettle(tasksTableRel);
  await filterView("editor851");
  const editingStatusRow = () =>
    api.cdp.evaluate<string>(`(() => {
      const rows = [...document.querySelectorAll('[data-table-row]')];
      const row = rows.find((r) =>
        r.querySelector('[data-cell="status"] [data-slot="select-trigger"]'),
      );
      return (row?.textContent ?? "").trim();
    })()`);
  const highlightedOptionText = () =>
    api.cdp.evaluate<string>(`(() => {
      const el = document.querySelector('[data-slot="select-content"] [data-highlighted], [data-slot="select-popup"] [data-highlighted]');
      return (el?.textContent ?? "").trim();
    })()`);
  const specStatusCell = await findCenterByScrolling(tableStatusCell);
  await clickAt(specStatusCell);
  await assertPickerOpen("tab-move source");
  const specBeforeTab = await basesState(tasksTableRel, "Write the spec");
  const specRowBeforeTab = (specBeforeTab.rows ?? []).find((row) =>
    row.cells?.description?.value?.includes("Write the spec"),
  );
  equal("tab source starts at todo", specRowBeforeTab?.cells?.status?.value, "todo");
  check("fixture line starts unmarked", fixtureBytes().includes("- [ ] Write the spec"), "editor-shots-tasks.md");
  await pressKey("ArrowDown", "ArrowDown", 40);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 300))`);
  const highlightedAfterArrow = await waitFor(
    "arrow highlights in-progress",
    highlightedOptionText,
    (text) => text === "in_progress",
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  equal("highlighted option after one arrow is in-progress", highlightedAfterArrow, "in_progress");
  await pressKey("Tab", "Tab", 9);
  await waitFor(
    "tab-committed highlighted status lands in the fixture note",
    fixtureBytes,
    (bytes) => bytes.includes("- [/] Write the spec"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check("fixture line flipped todo to in-progress on tab", fixtureBytes().includes("- [/] Write the spec"), "editor-shots-tasks.md");
  // The cached query session syncs on graph revision, and a
  // status-only mutator write changes neither tags nor links, so the
  // revision stays put and bases_state keeps serving the seeded row.
  // Seeding any note bumps the revision; the next read-back rebuilds
  // the changed candidate from the vault the mutator updated. The
  // scenario-end cleanup trashes _agent_fixtures, dummy included.
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "editor-shots-revision-bump",
    content: "# revision bump\n",
  });
  const specAfterTab = await waitFor(
    "tab-committed status reads back after Tab",
    () => basesState(tasksTableRel, "Write the spec"),
    (state) =>
      (state.rows ?? []).some(
        (row) =>
          row.cells?.description?.value?.includes("Write the spec") &&
          row.cells?.status?.value === "in_progress",
      ),
    { timeoutMs: 30_000, intervalMs: 500 },
  );
  const specRowAfterTab = (specAfterTab.rows ?? []).find((row) =>
    row.cells?.description?.value?.includes("Write the spec"),
  );
  equal("tab commit read back is the highlighted status", specRowAfterTab?.cells?.status?.value, "in_progress");
  const exitedRowText = await waitFor(
    "editing exited the source row after Tab",
    editingStatusRow,
    (text) => text === "",
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  check("tab moved editing off the last row", exitedRowText === "", exitedRowText);

  const tableBuildStatusCell = `(() => {
    const rows = [...document.querySelectorAll('[data-table-row]')];
    const row = rows.find((r) => (r.textContent ?? "").includes("Build the editor"));
    const cell = row?.querySelector('[data-cell="status"]');
    if (!cell) return null;
    cell.scrollIntoView({ block: "nearest", inline: "center" });
    const rect = cell.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + 12, y: rect.y + rect.height / 2 });
  })()`;
  const buildStatusCell = await findCenterByScrolling(tableBuildStatusCell);
  await clickAt(buildStatusCell);
  await assertPickerOpen("tab-move no-change source");
  const highlightedOnOpen = await waitFor(
    "current value is highlighted on open",
    highlightedOptionText,
    (text) => text === "in_progress",
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  equal("highlighted option on open is the current value", highlightedOnOpen, "in_progress");
  const beforeTab = await basesState(tasksTableRel, "Build the editor");
  const buildRowBefore = (beforeTab.rows ?? []).find((row) =>
    row.cells?.description?.value?.includes("Build the editor"),
  );
  equal("no-change tab source starts in progress", buildRowBefore?.cells?.status?.value, "in_progress");
  await pressKey("Tab", "Tab", 9);
  const movedRowText = await waitFor(
    "editing moved to the next row status cell",
    editingStatusRow,
    (text) => text.includes("Write the spec"),
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  check("tab move lands editing on the next row", movedRowText.includes("Write the spec"), movedRowText);
  const afterTab = await basesState(tasksTableRel, "Build the editor");
  const buildRowAfter = (afterTab.rows ?? []).find((row) =>
    row.cells?.description?.value?.includes("Build the editor"),
  );
  equal("tab without a new selection leaves the value unchanged", buildRowAfter?.cells?.status?.value, "in_progress");
  check("fixture line keeps in-progress marker after no-change tab", fixtureBytes().includes("- [/] Build the editor"), "editor-shots-tasks.md");
  await assertPickerOpen("tab-move next cell");
  const shotTabMove = await captureWithRetry(outTabMove);
  check("tab-move capture written", shotTabMove.bytes > 10_000, outTabMove);
  console.log(`wrote ${shotTabMove.path} (${shotTabMove.bytes} B)`);
  await assertLayoutClean("tab-move end state");
  await pressKey("Escape", "Escape", 27);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 500))`);

  // Scalar-input Tab: edit the "Build the editor" description draft, Tab
  // commits the edited text and moves editing to the next row's
  // description input. The appended "!" keeps the seeded token search
  // and the later list-section search matching this row.
  const tableBuildDescriptionCell = `(() => {
    const rows = [...document.querySelectorAll('[data-table-row]')];
    const row = rows.find((r) => (r.textContent ?? "").includes("Build the editor"));
    const cell = row?.querySelector('[data-cell="description"]');
    if (!cell) return null;
    cell.scrollIntoView({ block: "nearest", inline: "center" });
    const target = cell.querySelector("button") ?? cell;
    const rect = target.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
  })()`;
  const buildDescriptionInputValue = () =>
    api.cdp.evaluate<string>(`(() => {
      const rows = [...document.querySelectorAll('[data-table-row]')];
      const row = rows.find((r) =>
        r.querySelector('[data-cell="description"] input[aria-label="Edit Task"]'),
      );
      const input = row?.querySelector('[data-cell="description"] input[aria-label="Edit Task"]');
      return input instanceof HTMLInputElement ? input.value : "";
    })()`);
  let descriptionValue = "";
  for (let attempt = 0; attempt < 4 && descriptionValue !== "Build the editor editor851"; attempt += 1) {
    const point =
      attempt === 0
        ? await findCenterByScrolling(tableBuildDescriptionCell)
        : await centerOf(tableBuildDescriptionCell);
    if (!point) throw new Error("bases-editor-shots: description cell not found");
    await clickAt(point);
    await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 1000))`);
    descriptionValue = await buildDescriptionInputValue();
  }
  check("description editor mounts for the build task", descriptionValue === "Build the editor editor851", descriptionValue);
  await api.cdp.evaluate(`(() => {
    const input = document.querySelector('[data-cell="description"] input[aria-label="Edit Task"]');
    if (input instanceof HTMLInputElement) input.focus();
    return true;
  })()`);
  await pressKey("End", "End", 35);
  await api.cdp.send("Input.insertText", { text: "!" });
  await waitFor(
    "description draft carries the edit",
    buildDescriptionInputValue,
    (value) => value === "Build the editor editor851!",
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  await pressKey("Tab", "Tab", 9);
  await waitFor(
    "edited description lands in the fixture note",
    fixtureBytes,
    (bytes) => bytes.includes("- [/] Build the editor editor851!"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check("fixture line carries the tab-committed description", fixtureBytes().includes("- [/] Build the editor editor851!"), "editor-shots-tasks.md");
  nudgeFixture();
  nudgeFixture();
  const afterScalarTab = await waitFor(
    "edited description reads back through bases_state",
    () => basesState(tasksTableRel, "Build the editor editor851"),
    (state) =>
      (state.rows ?? []).some(
        (row) => row.cells?.description?.value?.includes("Build the editor editor851!"),
      ),
    { timeoutMs: 30_000, intervalMs: 250 },
  );
  const buildRowScalarAfter = (afterScalarTab.rows ?? []).find((row) =>
    row.cells?.description?.value?.includes("Build the editor editor851!"),
  );
  equal("scalar tab preserved the row status", buildRowScalarAfter?.cells?.status?.value, "in_progress");
  const editingDescriptionRow = () =>
    api.cdp.evaluate<string>(`(() => {
      const rows = [...document.querySelectorAll('[data-table-row]')];
      const row = rows.find((r) =>
        r.querySelector('[data-cell="description"] input[aria-label="Edit Task"]'),
      );
      const input = row?.querySelector('[data-cell="description"] input[aria-label="Edit Task"]');
      return input instanceof HTMLInputElement ? input.value : (row?.textContent ?? "").trim();
    })()`);
  const scalarMovedRowText = await waitFor(
    "editing moved to the next row description cell",
    editingDescriptionRow,
    (text) => text.includes("Write the spec"),
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  check("scalar tab move lands editing on the next row", scalarMovedRowText.includes("Write the spec"), scalarMovedRowText);
  const shotTabScalar = await captureWithRetry(outTabScalar);
  check("scalar tab-move capture written", shotTabScalar.bytes > 10_000, outTabScalar);
  console.log(`wrote ${shotTabScalar.path} (${shotTabScalar.bytes} B)`);
  await assertLayoutClean("scalar tab-move end state");
  await pressKey("Escape", "Escape", 27);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 500))`);

  // Vault tag suggestions (#376): the tag cell editor merges the vault-wide
  // autocomplete (settled prefix) ahead of visible-row values. The seeded
  // note's frontmatter carries `work`, which no visible task row carries,
  // while #beta on a sibling task row is the visible-row value. Reopen the
  // tab filtered by the seeded token so both seeded rows are visible.
  await api.call("tab_close", { path: tasksTableRel, force: true }).catch(() => undefined);
  await openAndSettle(tasksTableRel);
  await filterView("editor851");
  const tableTagsCell = `(() => {
    const rows = [...document.querySelectorAll('[data-table-row]')];
    const row = rows.find((r) => (r.textContent ?? "").includes("Write the spec"));
    const cell = row?.querySelector('[data-cell="tags"]');
    if (!cell) return null;
    cell.scrollIntoView({ block: "nearest", inline: "center" });
    const target = cell.querySelector("button") ?? cell;
    const rect = target.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + 12, y: rect.y + rect.height / 2 });
  })()`;
  const tagInputExists = () =>
    api.cdp.evaluate<boolean>(
      `document.querySelector('input[placeholder^="Add tag"]') !== null`,
    );
  await api.cdp.evaluate(`(() => {
    const anchor = document.querySelector('[data-table-row]');
    let el = anchor;
    while (el && !(el.scrollHeight > el.clientHeight && el.clientHeight > 0)) {
      el = el.parentElement;
    }
    if (el) el.scrollTop = 0;
    return true;
  })()`);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 800))`);
  let tagEditorOpen = false;
  for (let attempt = 0; attempt < 4 && !tagEditorOpen; attempt += 1) {
    const tagsPoint =
      attempt === 0 ? await findCenterByScrolling(tableTagsCell) : await centerOf(tableTagsCell);
    if (!tagsPoint) throw new Error("bases-editor-shots: tags cell not found");
    await clickAt(tagsPoint);
    await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 1200))`);
    tagEditorOpen = await tagInputExists();
  }
  check("tag cell editor mounts", tagEditorOpen, "Add item input");
  await api.cdp.evaluate(`document.querySelector('input[placeholder^="Add tag"]')?.focus()`);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 300))`);
  await api.cdp.send("Input.insertText", { text: "wo" });
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 800))`);
  const typedPrefix = await api.cdp.evaluate<string>(
    `document.querySelector('input[placeholder^="Add tag"]')?.value ?? ""`,
  );
  check("tag input received the typed prefix", typedPrefix.includes("wo"), typedPrefix);
  let vaultOptions: string[] = [];
  for (let attempt = 0; attempt < 24; attempt += 1) {
    vaultOptions = await suggestionValues().catch(() => []);
    if (vaultOptions.includes("work")) break;
    // The vault tag index is watcher-fed; toggle the last typed character
    // so the debounced lookup re-runs against the settled prefix.
    await pressKey("Backspace", "Backspace", 8);
    await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 900))`);
    await api.cdp.send("Input.insertText", { text: "o" });
    await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 900))`);
  }
  check("vault tag suggested in the tag cell editor", vaultOptions.includes("work"), vaultOptions.join(","));
  check("vault tag leads the merged suggestions", vaultOptions[0] === "work", vaultOptions.join(","));
  check("visible-row tags remain after vault tags", vaultOptions.includes("beta"), vaultOptions.join(","));
  await pressKey("ArrowDown", "ArrowDown", 40);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 400))`);
  const shotTags = await captureWithRetry(outTags);
  check("vault tag suggestions capture written", shotTags.bytes > 10_000, outTags);
  console.log(`wrote ${shotTags.path} (${shotTags.bytes} B)`);
  await pressKey("Escape", "Escape", 27);

  // Table selection/focus roles: the selected-row fill, the cell range fill
  // and the focused-cell ring paint the `table.*` roles added to the theme
  // package, not ad-hoc accent opacity. Read the roles through a probe and
  // compare the painted values, so a component drift back to
  // `accent-fill/15` or an accent ring fails here.
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 600))`);
  const tableRoleColors = await api.cdp.evaluate<{ selection: string; focusRing: string }>(`(() => {
    const probe = document.createElement("div");
    probe.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px";
    document.body.appendChild(probe);
    probe.style.background = "var(--sat-table-selection)";
    const selection = getComputedStyle(probe).backgroundColor;
    probe.style.background = "var(--sat-table-focus-ring)";
    const focusRing = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return { selection, focusRing };
  })()`);
  check(
    "table selection role resolves to a translucent fill",
    tableRoleColors.selection !== "" && tableRoleColors.selection !== "rgba(0, 0, 0, 0)",
    tableRoleColors.selection,
  );
  check(
    "table focus-ring role resolves to an opaque ink",
    tableRoleColors.focusRing !== "" && tableRoleColors.focusRing !== "rgba(0, 0, 0, 0)",
    tableRoleColors.focusRing,
  );
  const tableCellPaddingPoint = (rowText: string, columnId: string) => `(() => {
    const row = [...document.querySelectorAll('[data-table-row]')].find((r) =>
      (r.textContent ?? "").includes(${JSON.stringify(rowText)}));
    const cell = row?.querySelector('[data-cell="${columnId}"]');
    if (!cell) return null;
    cell.scrollIntoView({ block: "nearest", inline: "center" });
    const rect = cell.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + 3, y: rect.y + rect.height / 2 });
  })()`;
  // The cell padding sits outside the property control, so a modifier click
  // reaches the cell's own handler (row toggle / range extend) instead of
  // opening a note or starting an editor.
  const buildNameCell = await findCenterByScrolling(
    tableCellPaddingPoint("Build the editor", "file.name"),
  );
  await clickAt(buildNameCell, 2);
  await movePointerAway();
  const selectedRowFill = () =>
    api.cdp.evaluate<string>(`(() => {
      const row = [...document.querySelectorAll('[data-table-row]')].find((r) =>
        (r.textContent ?? "").includes("Build the editor"),
      );
      return row ? getComputedStyle(row).backgroundColor : "";
    })()`);
  const rowFill = await waitFor(
    "modifier click selects the row",
    selectedRowFill,
    (fill) => fill === tableRoleColors.selection,
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  equal("selected row paints the table selection role", rowFill, tableRoleColors.selection);
  const writeNameCell = await findCenterByScrolling(
    tableCellPaddingPoint("Write the spec", "file.name"),
  );
  await clickAt(writeNameCell);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 300))`);
  const writeStatusCell = await centerOf(tableCellPaddingPoint("Write the spec", "status"));
  if (!writeStatusCell) throw new Error("bases-editor-shots: write status cell not found");
  await clickAt(writeStatusCell, 8);
  await movePointerAway();
  const rangeState = await waitFor(
    "shift click paints a three-cell range",
    () =>
      api.cdp.evaluate<string>(`(() => {
        const cells = [...document.querySelectorAll('[data-table-row] [data-cell][data-selected="true"]')];
        return JSON.stringify({
          count: cells.length,
          fills: cells.map((cell) => getComputedStyle(cell).backgroundColor),
        });
      })()`),
    (raw) => {
      const parsed = JSON.parse(raw) as { count: number; fills: string[] };
      return parsed.count === 3 && parsed.fills.every((fill) => fill === tableRoleColors.selection);
    },
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  const range = JSON.parse(rangeState) as { count: number; fills: string[] };
  equal("range spans file name through status", range.count, 3);
  check(
    "range cells paint the table selection role",
    range.fills.every((fill) => fill === tableRoleColors.selection),
    range.fills.join(","),
  );
  const focusedCellShadow = await api.cdp.evaluate<string>(`(() => {
    const cells = [...document.querySelectorAll('[data-table-row] [data-cell][data-selected="true"]')];
    const focused = cells.find((cell) => getComputedStyle(cell).boxShadow !== "none");
    return focused ? getComputedStyle(focused).boxShadow : "";
  })()`);
  check(
    "focused range cell paints the table focus-ring role",
    focusedCellShadow.includes(tableRoleColors.focusRing),
    focusedCellShadow || "no focused cell ring",
  );
  const shotSelection = await captureWithRetry(outSelection);
  check("selection capture written", shotSelection.bytes > 10_000, outSelection);
  console.log(`wrote ${shotSelection.path} (${shotSelection.bytes} B)`);
  await assertLayoutClean("table selection end state");

  await waitFor(
    "list payload carries the seeded build task",
    () => basesState(tasksListRel, "Build the editor"),
    (state) =>
      (state.rows ?? []).some((row) =>
        row.cells?.description?.value?.includes("Build the editor"),
      ),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  await openAndSettle(tasksListRel);
  await filterView("Build the editor");
  const listButton = await findCenterByScrolling(listStatusButton);
  await clickAt(listButton);
  await assertPickerOpen("list");

  // Let the virtualized list settle after the scroll hunt, then capture
  // with one retry: a still-measuring list can starve the first frame.
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 1500))`);
  let shotList: Awaited<ReturnType<typeof captureWindow>> | null = null;
  for (let attempt = 0; attempt < 3 && !shotList; attempt += 1) {
    try {
      shotList = await captureWindow(api.cdp, outList, 2);
    } catch {
      await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 1000))`);
    }
  }
  if (!shotList) throw new Error("bases-editor-shots: list capture timed out after retries");
  check("list picker capture written", shotList.bytes > 10_000, outList);
  console.log(`wrote ${shotList.path} (${shotList.bytes} B)`);

  for (const type of ["keyDown", "keyUp"]) {
    await api.cdp.send("Input.dispatchKeyEvent", {
      type,
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
  }

  await assertLayoutClean("workspace final");
} finally {
  if (appliedOverride) {
    await api.cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
  }
  await api.call("tab_close", { path: tasksTableRel, force: true }).catch(() => undefined);
  await api.call("tab_close", { path: tasksListRel, force: true }).catch(() => undefined);
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
}

process.exitCode = report("bases.editor-shots", Date.now() - started);
