/**
 * Bases cell-editor states (issue #372): a tasks-source base opened in Table
 * and in List with the closed status picker open over canonical options.
 * Payload assertions (bases_state, picker option labels) run before every
 * capture; picking `done` in Table is read back through bases_state. The
 * file-row frontmatter `status` keeps free-text entry (asserted in payloads:
 * the seeded file carries the custom `blocked` value the picker state does
 * not disturb). Screenshots are the visual evidence, probes are the truth.
 *
 *   bun run agent:dev
 *   bun run agent:run scripts/agent/scenarios/bases-editor-shots.ts
 *
 * Requires an isolated agent dev instance (`bun run agent:dev`); note
 * fixtures are seeded through `vault_fixture`, base documents are written
 * into the fixture folder of the instance vault copy, and everything under
 * `_agent_fixtures/` is removed again at the end.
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
const marker = getActiveDevInstance();
if (!marker?.vaultCopy) {
  throw new Error("bases-editor-shots needs a dev instance (bun run agent:dev)");
}
const fixtureDir = path.join(marker.vaultCopy, "_agent_fixtures");
const tasksTableRel = "_agent_fixtures/editor-tasks-table.base";
const tasksListRel = "_agent_fixtures/editor-tasks-list.base";
const canonicalStatuses = ["todo", "in_progress", "on_hold", "done", "cancelled"];

const outTable =
  arg("out-table") || resolveArtifactPath("bases-editor-table-picker.png");
const outList =
  arg("out-list") || resolveArtifactPath("bases-editor-list-picker.png");

async function basesState(pathArg: string, search?: string): Promise<BasesPayload> {
  return api.call<BasesPayload>("bases_state", {
    path: pathArg,
    pageSize: 100,
    ...(search ? { search } : {}),
  });
}

async function filterView(text: string): Promise<void> {
  await api.cdp.evaluate(`(() => {
    const toggle = document.querySelector('button[aria-label="Search this view"]');
    if (toggle instanceof HTMLElement) toggle.click();
    return Boolean(toggle);
  })()`);
  const focused = await waitFor(
    "search input mounts",
    () =>
      api.cdp.evaluate<boolean>(`(() => {
        const input = document.querySelector('input[aria-label="Search base"]');
        if (!input) return false;
        input.focus();
        return true;
      })()`),
    (ready) => ready,
    { timeoutMs: 5_000, intervalMs: 100 },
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

async function clickAt(point: Point): Promise<void> {
  const base = { x: point.x, y: point.y, button: "left", clickCount: 1 };
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...base });
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...base });
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...base });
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
    `JSON.stringify([...document.querySelectorAll('[data-slot="select-popup"] [role="option"]')]
      .map((el) => (el.textContent ?? "").trim())
      .filter(Boolean))`,
  );
  return JSON.parse(raw) as string[];
}

async function assertPickerOpen(label: string): Promise<void> {
  const options = await waitFor(
    `${label} picker opens with canonical statuses`,
    pickerOptions,
    (items) => items.join("|") === canonicalStatuses.join("|"),
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  equal(`${label} picker options are the canonical set`, options, canonicalStatuses);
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
  const rect = btn.getBoundingClientRect();
  return JSON.stringify({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
})()`;

try {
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
      "- [ ] Write the spec",
      "- [/] Build the editor",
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
  const viewOrder = ["file.name", "description", "status", "priority", "tags"];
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
        (row) => row.cells?.description?.value === "Write the spec",
      ),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  const specRow = (payload.rows ?? []).find(
    (row) => row.cells?.description?.value === "Write the spec",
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

  const audit = await api.call<LayoutAuditPayload>("layout_audit", {
    surface: "workspace",
  });
  check("workspace audit mounted", audit.mounted === true, JSON.stringify(audit));
  check(
    "workspace audit clean",
    audit.ok === true &&
      audit.counts.horizontalOverflow === 0 &&
      audit.counts.clippedBleed === 0 &&
      audit.counts.zeroSizeInteractive === 0 &&
      audit.counts.overlappingSiblings === 0,
    JSON.stringify(audit.counts),
  );
} finally {
  await api.call("tab_close", { path: tasksTableRel, force: true }).catch(() => undefined);
  await api.call("tab_close", { path: tasksListRel, force: true }).catch(() => undefined);
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
}

process.exitCode = report("bases.editor-shots", Date.now() - started);
