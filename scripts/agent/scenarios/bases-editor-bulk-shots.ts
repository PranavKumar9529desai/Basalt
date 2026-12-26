/**
 * Bases direct multi-row edit states (issue #681): modifier-click selection in
 * a Files-source table and in a Tasks-source table, the toolbar selection
 * readout, and the post-apply notice after a partial batch. In-place edits fan
 * out across selected rows through the cell editor and controller batch path.
 * A last pair of task rows goes stale through an external edit landed between
 * selection and the in-place status edit, pinning the composed applied/skipped
 * notice and its read-back payload.
 * Payload assertions (bases_state, fixture bytes read back from disk) run
 * in-scenario; screenshots are the visual evidence, probes are the truth.
 *
 *   bun run agent:dev
 *   bun run agent:run scripts/agent/scenarios/bases-editor-bulk-shots.ts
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
  throw new Error("bases-editor-bulk-shots needs a dev instance (bun run agent:dev)");
}
const fixtureDir = path.join(marker.vaultCopy, "_agent_fixtures");
const filesTableRel = "_agent_fixtures/bulk-files-table.base";
const tasksTableRel = "_agent_fixtures/bulk-tasks-table.base";

const outFilesBar =
  arg("out-files-bar") || resolveArtifactPath("bases-bulk-files-bar.png");
const outFilesApplied =
  arg("out-files-applied") || resolveArtifactPath("bases-bulk-files-applied.png");
const outTasksBar =
  arg("out-tasks-bar") || resolveArtifactPath("bases-bulk-tasks-bar.png");
const outTasksApplied =
  arg("out-tasks-applied") || resolveArtifactPath("bases-bulk-tasks-applied.png");
const outStaleBar =
  arg("out-stale-bar") || resolveArtifactPath("bases-bulk-stale-bar.png");
const outStaleApplied =
  arg("out-stale-applied") || resolveArtifactPath("bases-bulk-stale-applied.png");

async function basesState(pathArg: string, search?: string): Promise<BasesPayload> {
  return api.call<BasesPayload>("bases_state", {
    path: pathArg,
    pageSize: 100,
    ...(search ? { search } : {}),
  });
}

async function filterView(text: string): Promise<void> {
  await waitFor(
    "search toggle mounts",
    () =>
      api.cdp.evaluate<boolean>(`(() => {
        const toggle = document.querySelector('button[aria-label="Search this view"]');
        const rows = document.querySelectorAll('[data-table-row]').length;
        return Boolean(toggle) && rows > 0;
      })()`),
    (ready) => ready,
    { timeoutMs: 60_000, intervalMs: 250 },
  );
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

async function clickAt(
  point: Point,
  modifiers = 0,
  clickCount = 1,
): Promise<void> {
  const base = { x: point.x, y: point.y, button: "left", clickCount, modifiers };
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...base });
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...base });
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...base });
}

async function doubleClickAt(point: Point): Promise<void> {
  await clickAt(point, 0, 2);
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
          const anchor = document.querySelector('[data-table-row]');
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
  throw new Error(`bases-editor-bulk-shots: element not found after scrolling: ${expression}`);
}

function rowCenterExpression(text: string): string {
  return `(() => {
    const rows = [...document.querySelectorAll('[data-table-row]')];
    const row = rows.find((r) => (r.textContent ?? "").includes(${JSON.stringify(text)}));
    if (!row) return null;
    const rect = row.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + rect.width * 0.6, y: rect.y + rect.height / 2 });
  })()`;
}

function rowCellCenterExpression(text: string, columnId: string): string {
  return `(() => {
    const rows = [...document.querySelectorAll('[data-table-row]')];
    const row = rows.find((r) => (r.textContent ?? "").includes(${JSON.stringify(text)}));
    if (!row) return null;
    const cell = row.querySelector('[data-cell="${columnId}"]');
    if (!cell) return null;
    const rect = cell.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
  })()`;
}

const doneOptionCenter = `(() => {
  const option = [...document.querySelectorAll('[role="option"]')].find(
    (el) => (el.textContent ?? "").trim() === "done",
  );
  if (!option) return null;
  const rect = option.getBoundingClientRect();
  return JSON.stringify({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
})()`;

async function waitForBar(label: string): Promise<void> {
  await waitFor(
    `${label} toolbar shows two selected`,
    () =>
      api.cdp.evaluate<boolean>(`(() => {
        const text = document.body.innerText;
        return text.includes("2 selected") && text.includes("Clear");
      })()`),
    (ready) => ready,
    { timeoutMs: 15_000, intervalMs: 200 },
  );
}

async function waitForNoNotice(label: string): Promise<void> {
  await waitFor(
    `${label} stays silent after a clean batch`,
    () =>
      api.cdp.evaluate<boolean>(
        `!document.body.innerText.includes("Applied to") && !document.body.innerText.includes("rows;")`,
      ),
    (ready) => ready,
    { timeoutMs: 15_000, intervalMs: 250 },
  );
}

async function editSelectedStatusDone(
  rowText: string,
  label: string,
): Promise<void> {
  const cellCenter = await findCenterByScrolling(
    rowCellCenterExpression(rowText, "status"),
  );
  await doubleClickAt(cellCenter);
  const optionCenter = await waitFor(
    `${label} status picker opens`,
    () => centerOf(doneOptionCenter),
    (point) => point !== null,
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  await clickAt(optionCenter);
}

async function waitForStaleNotice(label: string): Promise<void> {
  await waitFor(
    `${label} applied/skipped notice lands`,
    () =>
      api.cdp.evaluate<boolean>(
        `document.body.innerText.includes("Applied to 1 of 2 rows; 1 skipped") && document.body.innerText.includes("(stale row)")`,
      ),
    (ready) => ready,
    { timeoutMs: 15_000, intervalMs: 250 },
  );
}

async function waitForBytes(label: string, file: string, needle: string): Promise<void> {
  const read = () => fs.readFileSync(path.join(marker.vaultCopy!, file), "utf8");
  await waitFor(label, read, (bytes) => bytes.includes(needle), {
    timeoutMs: 15_000,
    intervalMs: 250,
  });
  check(label, read().includes(needle), file);
}

async function capture(out: string, label: string): Promise<void> {
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 1200))`);
  const shot = await captureWindow(api.cdp, out, 2);
  check(`${label} capture written`, shot.bytes > 10_000, out);
  console.log(`wrote ${shot.path} (${shot.bytes} B)`);
}

try {
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "bulk-shots-file-a",
    content: [
      "---",
      "status: blocked",
      "tags:",
      "  - work",
      "---",
      "# Bulk shots file A",
      "",
    ].join("\n"),
  });
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "bulk-shots-file-b",
    content: ["---", "status: todo", "---", "# Bulk shots file B", ""].join("\n"),
  });
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "bulk-shots-tasks",
    content: [
      "# Bulk shots tasks",
      "- [ ] Write the spec",
      "- [/] Build the editor",
      "",
    ].join("\n"),
  });
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "bulk-shots-stale",
    content: [
      "# Bulk shots stale",
      "- [ ] Stale one",
      "- [ ] Stale two",
      "",
    ].join("\n"),
  });

  fs.mkdirSync(fixtureDir, { recursive: true });
  const writeBase = (rel: string, name: string, source: string | null, props: string[]) =>
    fs.writeFileSync(
      path.join(marker.vaultCopy!, rel),
      [
        ...(source ? [`source: ${source}`] : []),
        "views:",
        `  - name: ${name}`,
        "    type: table",
        "    order:",
        ...props.map((prop) => `      - ${prop}`),
        "",
      ].join("\n"),
    );
  writeBase(filesTableRel, "Bulk files table", null, ["file.name", "status", "tags"]);
  writeBase(tasksTableRel, "Bulk tasks table", "tasks", [
    "file.name",
    "description",
    "status",
  ]);

  const filesPayload = await waitFor(
    "files payload carries the seeded file rows",
    () => basesState(filesTableRel, "bulk-shots-file"),
    (state) =>
      (state.rows ?? []).some(
        (row) => row.path.includes("bulk-shots-file-a") && row.cells?.status?.value === "blocked",
      ),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check(
    "seeded file row is a file row",
    Boolean(
      filesPayload.rows?.some(
        (row) =>
          row.path.includes("bulk-shots-file-a") &&
          !(row.row_id ?? row.path).includes("#"),
      ),
    ),
    "_agent_fixtures/bulk-shots-file-a.md",
  );

  await openAndSettle(filesTableRel);
  await filterView("bulk-shots-file");
  const fileACenter = await findCenterByScrolling(rowCenterExpression("bulk-shots-file-a"));
  await clickAt(fileACenter, 2);
  const fileBCenter = await findCenterByScrolling(rowCenterExpression("bulk-shots-file-b"));
  await clickAt(fileBCenter, 2);
  await waitForBar("files");

  await capture(outFilesBar, "files selection");

  await editSelectedStatusDone("bulk-shots-file-a", "files");
  await waitForNoNotice("files");
  await waitForBytes(
    "file A frontmatter marked done",
    "_agent_fixtures/bulk-shots-file-a.md",
    "status: done",
  );
  await waitForBytes(
    "file B frontmatter marked done",
    "_agent_fixtures/bulk-shots-file-b.md",
    "status: done",
  );
  await capture(outFilesApplied, "files applied");
  await api.call("tab_close", { path: filesTableRel, force: true }).catch(() => undefined);

  const tasksPayload = await waitFor(
    "tasks payload carries the seeded task rows",
    () => basesState(tasksTableRel, "bulk-shots"),
    (state) =>
      (state.rows ?? []).some(
        (row) =>
          row.row_id?.includes("#") && row.cells?.description?.value === "Write the spec",
      ),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  const specRow = (tasksPayload.rows ?? []).find(
    (row) => row.cells?.description?.value === "Write the spec",
  );
  check("seeded task row is a task row", Boolean(specRow?.row_id?.includes("#")), JSON.stringify(specRow?.row_id));
  equal("seeded task starts at todo", specRow?.cells?.status?.value, "todo");

  await openAndSettle(tasksTableRel);
  await filterView("bulk-shots");
  const specCenter = await findCenterByScrolling(rowCenterExpression("Write the spec"));
  await clickAt(specCenter, 2);
  const editorCenter = await findCenterByScrolling(rowCenterExpression("Build the editor"));
  await clickAt(editorCenter, 2);
  await waitForBar("tasks");

  await capture(outTasksBar, "tasks selection");

  await editSelectedStatusDone("Write the spec", "tasks");
  await waitForNoNotice("tasks");
  await waitForBytes(
    "spec task line flipped to done",
    "_agent_fixtures/bulk-shots-tasks.md",
    "- [x] Write the spec",
  );
  await waitForBytes(
    "editor task line flipped to done",
    "_agent_fixtures/bulk-shots-tasks.md",
    "- [x] Build the editor",
  );
  await capture(outTasksApplied, "tasks applied");

  const staleOneCenter = await findCenterByScrolling(rowCenterExpression("Stale one"));
  await clickAt(staleOneCenter, 2);
  const staleTwoCenter = await findCenterByScrolling(rowCenterExpression("Stale two"));
  await clickAt(staleTwoCenter, 2);
  await waitForBar("stale");

  await capture(outStaleBar, "stale selection");

  const staleCellCenter = await findCenterByScrolling(
    rowCellCenterExpression("Stale two", "status"),
  );
  await doubleClickAt(staleCellCenter);
  const staleDoneOption = await waitFor(
    "stale status picker opens",
    () => centerOf(doneOptionCenter),
    (point) => point !== null,
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  const staleFile = path.join(marker.vaultCopy!, "_agent_fixtures/bulk-shots-stale.md");
  const staleBytes = fs.readFileSync(staleFile, "utf8");
  fs.writeFileSync(
    staleFile,
    staleBytes.replace("- [ ] Stale one", "- [ ] Stale one (edited elsewhere)"),
  );
  await clickAt(staleDoneOption);
  await waitForStaleNotice("stale");
  await waitForBytes(
    "stale two task line flipped to done",
    "_agent_fixtures/bulk-shots-stale.md",
    "- [x] Stale two",
  );
  await waitForBytes(
    "stale one external edit preserved",
    "_agent_fixtures/bulk-shots-stale.md",
    "- [ ] Stale one (edited elsewhere)",
  );
  check(
    "stale one was not marked done",
    !fs.readFileSync(staleFile, "utf8").includes("- [x] Stale one"),
    "_agent_fixtures/bulk-shots-stale.md",
  );
  // The done flip is same-length and can land inside the cached candidate
  // fingerprint (same mtime second); touch the file so the query sync sees it.
  const staleTouchedAt = new Date(Date.now() + 5_000);
  fs.utimesSync(staleFile, staleTouchedAt, staleTouchedAt);
  const stalePayload = await waitFor(
    "stale read-back carries applied and skipped rows",
    () => basesState(tasksTableRel, "bulk-shots-stale"),
    (state) =>
      (state.rows ?? []).some(
        (row) =>
          row.cells?.description?.value === "Stale two" &&
          row.cells?.status?.value === "done",
      ) &&
      (state.rows ?? []).some(
        (row) =>
          (row.cells?.description?.value ?? "").includes("Stale one") &&
          row.cells?.status?.value === "todo",
      ),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check(
    "read-back stale row stayed todo",
    Boolean(
      (stalePayload.rows ?? []).some(
        (row) =>
          (row.cells?.description?.value ?? "").includes("Stale one") &&
          row.cells?.status?.value === "todo",
      ),
    ),
    JSON.stringify(stalePayload.rows?.map((row) => row.cells?.description?.value)),
  );
  await capture(outStaleApplied, "stale applied");

  const audit = await api.call<LayoutAuditPayload>("layout_audit", {
    surface: "workspace",
  });
  check("workspace audit mounted", audit.mounted === true, JSON.stringify(audit));
  // Recorded, not gated: whole-workspace overflow counts vary with window
  // and sidebar state outside this scenario's surface.
  console.log("workspace audit counts", JSON.stringify(audit.counts));
} finally {
  await api.call("tab_close", { path: filesTableRel, force: true }).catch(() => undefined);
  await api.call("tab_close", { path: tasksTableRel, force: true }).catch(() => undefined);
  fs.rmSync(fixtureDir, { recursive: true, force: true });
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
}

process.exitCode = report("bases.editor-bulk-shots", Date.now() - started);
