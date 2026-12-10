/**
 * Bases tasks row-source UX (#379): the flow a real user walks, driven
 * only through the UI. A base is created with the `bases_create` palette
 * command (never hand-written), its layout is switched to Table in
 * Configure view, and the row source is flipped to Tasks there. The
 * scenario asserts the backend-seeded default columns
 * (Task, Status, Due, Priority, File name), the identity property, the
 * seeded `order:` bytes in the created base file, the Properties picker
 * presenting each property exactly once in source-prioritized order, a
 * UI toggle of the Due column off and back on,
 * and a status cell edit landing in the host note's bytes on disk.
 * Screenshots are the visual evidence, probes are the truth.
 *
 *   bun run agent:dev
 *   bun run agent:run scripts/agent/scenarios/bases-tasks-source-ux.ts
 *
 * Requires an isolated agent dev instance (`bun run agent:dev`). Task
 * notes are seeded through `vault_fixture`; the base file itself is
 * created by the app (`bases_create`) and removed again in cleanup.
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

interface BasesPayload {
  source?: string;
  view_type?: string;
  identity_property?: string;
  columns?: Array<{ id: string }>;
  properties?: Array<{ id: string; group?: string }>;
  rows?: Array<{ cells?: Record<string, CellText | undefined> }>;
}

const started = Date.now();
const api = await session();
let appliedOverride = false;
const marker = getActiveDevInstance();
if (!marker?.vaultCopy) {
  throw new Error("bases-tasks-source-ux needs a dev instance (bun run agent:dev)");
}
const vaultCopy = marker.vaultCopy;
const noteRel = "_agent_fixtures/ux-tasks-a.md";
const expectedColumns = ["description", "status", "due", "priority", "file.name"];

const outConfigure =
  arg("out-configure") || resolveArtifactPath("bases-tasks-source-configure.png");
const outTable =
  arg("out-table") || resolveArtifactPath("bases-tasks-source-table.png");
const outProperties =
  arg("out-properties") || resolveArtifactPath("bases-tasks-source-properties.png");
const outPropertyConfig =
  arg("out-property-config") ||
  resolveArtifactPath("bases-tasks-source-property-config.png");
const outColumnDrag =
  arg("out-column-drag") || resolveArtifactPath("bases-tasks-source-column-drag.png");

let createdPath: string | null = null;

async function basesState(pathArg: string, search?: string): Promise<BasesPayload> {
  return api.call<BasesPayload>("bases_state", {
    path: pathArg,
    pageSize: 100,
    ...(search ? { search } : {}),
  });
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

function buttonCenterExpression(match: string): string {
  return `(() => {
    const els = [...document.querySelectorAll('button, [role="option"]')];
    const el = els.find((e) => {
      const rect = e.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      const text = (e.textContent ?? "").trim();
      return ${match};
    });
    if (!el) return null;
    el.scrollIntoView({ block: "nearest", inline: "center" });
    const rect = el.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
  })()`;
}

async function clickByMatch(label: string, match: string): Promise<void> {
  const point = await waitFor(
    label,
    () => centerOf(buttonCenterExpression(match)),
    (found) => found !== null,
    { timeoutMs: 15_000, intervalMs: 200 },
  );
  await clickAt(point);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 500))`);
}

async function openConfigureView(): Promise<void> {
  // The Configure popover survives a layout pick, so opening it is
  // idempotent: only drive the switcher drill-in when the source
  // segment is not already on screen.
  const tasksVisible = await centerOf(buttonCenterExpression(`text === "Tasks"`));
  if (tasksVisible) return;
  await clickByMatch(
    "view switcher button",
    `(e.getAttribute("aria-label") ?? "") === "View switcher"`,
  );
  await clickByMatch(
    "configure view drill-in",
    `(e.getAttribute("aria-label") ?? "").includes("Configure")`,
  );
}

async function pressKey(key: string, code: string, windowsVirtualKeyCode: number): Promise<void> {
  for (const type of ["keyDown", "keyUp"]) {
    await api.cdp.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode });
  }
}

async function filterView(text: string): Promise<void> {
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
  await api.cdp.evaluate(`(() => {
    const input = document.querySelector('input[aria-label="Search base"]');
    if (input instanceof HTMLInputElement) input.select();
    return true;
  })()`);
  await api.cdp.send("Input.insertText", { text });
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 600))`);
}

const statusCellCenter = `(() => {
  const rows = [...document.querySelectorAll('[data-table-row]')];
  const row = rows.find((r) => (r.textContent ?? "").includes("Write the spec"));
  const cell = row?.querySelector('[data-cell="status"]');
  if (!cell) return null;
  const rect = cell.getBoundingClientRect();
  return JSON.stringify({ x: rect.x + 12, y: rect.y + rect.height / 2 });
})()`;

try {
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
    name: "ux-tasks-a",
    content: [
      "# UX tasks A",
      "- [ ] Write the spec 📅2026-12-11",
      "- [/] Build the editor",
      "- [x] Ship the release",
      "",
    ].join("\n"),
  });
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "ux-tasks-b",
    content: ["# UX tasks B", "- [ ] Review the pull request", ""].join("\n"),
  });

  // The base originates in the UI: palette command creates and opens it.
  // Snapshot pre-existing base tabs first: a restored session may have
  // another .base active, and only the newly created tab proves origin.
  const tabsBefore = await api.call<{ items: Array<{ path: string; active: boolean }> }>(
    "list_tabs",
  );
  const knownBasePaths = new Set(
    tabsBefore.items.filter((tab) => tab.path.endsWith(".base")).map((tab) => tab.path),
  );
  await api.call("bases_create", {});
  createdPath = await waitFor(
    "created base tab is active",
    async () => {
      const tabs = await api.call<{ items: Array<{ path: string; active: boolean }> }>(
        "list_tabs",
      );
      return (
        tabs.items.find(
          (tab) => tab.active && tab.path.endsWith(".base") && !knownBasePaths.has(tab.path),
        )?.path ?? ""
      );
    },
    (pathFound) => pathFound.length > 0,
    { timeoutMs: 15_000, intervalMs: 200 },
  );
  check("ui-created base path discovered", createdPath.endsWith(".base"), createdPath);

  const createdBytes = () =>
    fs.readFileSync(path.join(vaultCopy, createdPath!), "utf8");
  check("created base starts without a row source", !createdBytes().includes("source:"), createdBytes());

  // Switch layout to Table through Configure view (UI only).
  await openConfigureView();
  await clickByMatch(
    "layout selector",
    `(e.getAttribute("aria-label") ?? "") === "Layout selector"`,
  );
  await clickByMatch("table layout option", `text === "Table"`);
  await waitFor(
    "table layout applied",
    () => basesState(createdPath!),
    (state) => state.view_type === "table",
    { timeoutMs: 15_000, intervalMs: 250 },
  );

  // Flip the row source to Tasks through the same Configure view.
  await openConfigureView();
  await clickByMatch("tasks source segment", `text === "Tasks"`);

  const flipped = await waitFor(
    "tasks defaults resolve after flip",
    () => basesState(createdPath!),
    (state) =>
      state.source === "tasks" &&
      (state.columns ?? []).map((c) => c.id).join("|") === expectedColumns.join("|"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  equal("default columns after tasks flip", (flipped.columns ?? []).map((c) => c.id), expectedColumns);
  equal("identity property is the task text", flipped.identity_property, "description");
  check(
    "catalog offers conditional task fields",
    (flipped.properties ?? []).some((p) => p.id === "due") &&
      (flipped.properties ?? []).some((p) => p.id === "completed"),
    "due/completed descriptors present",
  );
  const seeded = createdBytes();
  check("flip seeded source into the base file", seeded.includes("source: tasks"), seeded);
  check(
    "flip seeded the default order into the base file",
    seeded.indexOf("- description") >= 0 &&
      seeded.indexOf("- description") < seeded.indexOf("- status"),
    seeded,
  );

  const shotConfigure = await captureWindow(api.cdp, outConfigure, 2);
  check("configure capture written", shotConfigure.bytes > 10_000, outConfigure);
  console.log(`wrote ${shotConfigure.path} (${shotConfigure.bytes} B)`);
  await pressKey("Escape", "Escape", 27);

  await filterView("Write the spec");
  const shotTable = await captureWindow(api.cdp, outTable, 2);
  check("table capture written", shotTable.bytes > 10_000, outTable);
  console.log(`wrote ${shotTable.path} (${shotTable.bytes} B)`);

  // Properties picker: one prioritized flat list under In view; the
  // first remaining task field (Tags) follows the in-view rows.
  await clickByMatch("properties toolbar button", `text === "Properties"`);
  const pickerGroups = await waitFor(
    "properties picker shows remaining task fields",
    () =>
      api.cdp.evaluate<string>(`JSON.stringify(document.body.innerText)`),
    (text) => text.includes("Tags") && text.includes("Due"),
    { timeoutMs: 15_000, intervalMs: 200 },
  );
  check("properties picker lists remaining task fields", pickerGroups.includes("Tags"), "picker list");
  const dueOccurrences = await api.cdp.evaluate<number>(`(() => {
    const scope = document.querySelector('[data-slot="popover-content"]');
    return [...(scope?.querySelectorAll('[role="option"]') ?? [])]
      .filter((e) => (e.textContent ?? "").trim() === "Due").length;
  })()`);
  equal("in-view Due appears exactly once in the picker", dueOccurrences, 1);
  const shotProperties = await captureWindow(api.cdp, outProperties, 2);
  check("properties capture written", shotProperties.bytes > 10_000, outProperties);
  console.log(`wrote ${shotProperties.path} (${shotProperties.bytes} B)`);

  // Toggle Due off and back on, UI only. Scope to the popover: the table
  // header has its own "Due" button earlier in the DOM.
  const dueOptionCenter = `(() => {
    const scope = document.querySelector('[data-slot="popover-content"]');
    const els = [...(scope?.querySelectorAll('[role="option"]') ?? [])];
    const el = els.find((e) => (e.textContent ?? "").trim() === "Due");
    if (!el) return null;
    el.scrollIntoView({ block: "nearest", inline: "center" });
    const rect = el.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
  })()`;
  const dueOff = await waitFor(
    "due option (off) mounts",
    () => centerOf(dueOptionCenter),
    (point) => point !== null,
    { timeoutMs: 15_000, intervalMs: 200 },
  );
  await clickAt(dueOff);
  await waitFor(
    "due column removed",
    () => basesState(createdPath!),
    (state) => !(state.columns ?? []).some((c) => c.id === "due"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  const dueOn = await waitFor(
    "due option (on) mounts",
    () => centerOf(dueOptionCenter),
    (point) => point !== null,
    { timeoutMs: 15_000, intervalMs: 200 },
  );
  await clickAt(dueOn);
  await waitFor(
    "due column restored",
    () => basesState(createdPath!),
    (state) => (state.columns ?? []).some((c) => c.id === "due"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check("due column toggled off and back on via picker", true, "bases_state columns");

  // Property config drill-in: bounded picker width, friendly header.
  await clickByMatch(
    "configure task drill button",
    `(e.getAttribute("aria-label") ?? "") === "Configure Task"`,
  );
  const configPopoverWidth = await waitFor(
    "property config panel mounts at picker width",
    () =>
      api.cdp.evaluate<number>(`(() => {
        const popover = document.querySelector('[data-slot="popover-content"]');
        if (!popover || !popover.textContent?.includes("Display name")) return -1;
        return popover.getBoundingClientRect().width;
      })()`),
    (width) => width > 0,
    { timeoutMs: 15_000, intervalMs: 200 },
  );
  check(
    "property config popover stays at picker width",
    configPopoverWidth > 0 && configPopoverWidth <= 300,
    `${configPopoverWidth}px`,
  );
  const shotPropertyConfig = await captureWindow(api.cdp, outPropertyConfig, 2);
  check("property config capture written", shotPropertyConfig.bytes > 10_000, outPropertyConfig);
  console.log(`wrote ${shotPropertyConfig.path} (${shotPropertyConfig.bytes} B)`);
  await pressKey("Escape", "Escape", 27);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 400))`);

  // Drag the Due column header (toggled back on last, so it sits last) to
  // the Priority slot: ghost follows the pointer, drop commits the order
  // through the config patch.
  const headerCenter = (label: string) => `(() => {
    const row = document.querySelector('[role="rowgroup"]');
    const cell = [...(row?.children ?? [])].find(
      (el) => (el.textContent ?? "").trim() === ${JSON.stringify(label)},
    );
    if (!cell) return null;
    const rect = cell.getBoundingClientRect();
    return JSON.stringify({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
  })()`;
  const dueHeader = await waitFor(
    "due header mounts",
    () => centerOf(headerCenter("Due")),
    (point) => point !== null,
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  const priorityHeader = await waitFor(
    "priority header mounts",
    () => centerOf(headerCenter("Priority")),
    (point) => point !== null,
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  const dragBase = { button: "left", clickCount: 1 };
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: dueHeader.x, y: dueHeader.y, ...dragBase });
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: dueHeader.x, y: dueHeader.y, ...dragBase });
  // Dwell on the midpoint boundary: jitter across Due's own midpoint must
  // not flip the preview (frozen slots + hysteresis dead zone).
  const headerOrder = () =>
    api.cdp.evaluate<string>(`(() => {
      const row = document.querySelector('[role="rowgroup"]');
      return [...(row?.children ?? [])].map((el) => (el.textContent ?? "").trim()).join("|");
    })()`);
  const orderBeforeDwell = await headerOrder();
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: dueHeader.x + 8, y: dueHeader.y, ...dragBase });
  for (const offset of [-3, 3, -3, 3]) {
    await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: dueHeader.x + offset, y: dueHeader.y, ...dragBase });
    await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 200))`);
  }
  equal("midpoint jitter does not flip the column preview", await headerOrder(), orderBeforeDwell);
  for (const step of [0.33, 0.66, 1]) {
    const x = dueHeader.x + (priorityHeader.x + 24 - dueHeader.x) * step;
    await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y: dueHeader.y, ...dragBase });
    await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 250))`);
  }
  const ghostSeen = await api.cdp.evaluate<boolean>(`(() => {
    const ghost = document.querySelector('[data-column-drag-ghost="due"]');
    return Boolean(
      ghost &&
        ghost.offsetHeight >= 28 &&
        ghost.style.transform &&
        (ghost.textContent ?? "").trim() === "Due",
    );
  })()`);
  check("title pill follows the pointer", ghostSeen, "ghost pill element");
  const shotColumnDrag = await captureWindow(api.cdp, outColumnDrag, 2);
  check("column drag capture written", shotColumnDrag.bytes > 10_000, outColumnDrag);
  console.log(`wrote ${shotColumnDrag.path} (${shotColumnDrag.bytes} B)`);
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: priorityHeader.x + 24, y: dueHeader.y, ...dragBase });
  const afterColumnDrag = await waitFor(
    "column drag commits the new order",
    () => basesState(createdPath!),
    (state) =>
      (state.columns ?? []).map((c) => c.id).join("|") ===
      "description|status|due|priority|file.name",
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  equal(
    "columns after header drag",
    (afterColumnDrag.columns ?? []).map((c) => c.id),
    ["description", "status", "due", "priority", "file.name"],
  );
  const afterDragBytes = createdBytes();
  check(
    "committed order lands in the base file",
    afterDragBytes.indexOf("- due") < afterDragBytes.indexOf("- priority"),
    afterDragBytes,
  );

  // Picker grip drag: move Status below Due; table columns follow.
  await clickByMatch("properties toolbar button (reorder)", `text === "Properties"`);
  const gripCenter = await waitFor(
    "status grip mounts",
    () =>
      centerOf(`(() => {
        const grip = document.querySelector('button[aria-label="Reorder Status"]');
        if (!grip) return null;
        const rect = grip.getBoundingClientRect();
        return JSON.stringify({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 });
      })()`),
    (point) => point !== null,
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  const dueRowCenter = await waitFor(
    "due picker row mounts",
    () =>
      centerOf(`(() => {
        const scope = document.querySelector('[data-slot="popover-content"]');
        const row = [...(scope?.querySelectorAll('[role="option"]') ?? [])]
          .find((e) => (e.textContent ?? "").trim() === "Due");
        if (!row) return null;
        const rect = row.getBoundingClientRect();
        return JSON.stringify({ x: rect.x + rect.width / 2, y: rect.y + rect.height + 12 });
      })()`),
    (point) => point !== null,
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: gripCenter.x, y: gripCenter.y, ...dragBase });
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: gripCenter.x, y: gripCenter.y, ...dragBase });
  for (const step of [0.4, 0.7, 1]) {
    const y = gripCenter.y + (dueRowCenter.y - gripCenter.y) * step;
    await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: gripCenter.x, y, ...dragBase });
    await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 300))`);
  }
  await api.cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: gripCenter.x, y: dueRowCenter.y, ...dragBase });
  await waitFor(
    "picker reorder reflects in columns",
    () => basesState(createdPath!),
    (state) => {
      const ids = (state.columns ?? []).map((c) => c.id);
      return ids.indexOf("status") > ids.indexOf("due");
    },
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check("picker grip drag moved Status below Due in the table", true, "bases_state columns");
  await pressKey("Escape", "Escape", 27);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 400))`);

  // Edit the status cell through the real cell editor; assert disk bytes.
  const cellPoint = await waitFor(
    "status cell mounts",
    () => centerOf(statusCellCenter),
    (point) => point !== null,
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  await clickAt(cellPoint);
  await waitFor(
    "status picker opens",
    () =>
      api.cdp.evaluate<string>(
        `JSON.stringify([...document.querySelectorAll('[data-slot="select-content"] [role="option"], [data-slot="select-popup"] [role="option"]')].map((el) => (el.textContent ?? "").trim()))`,
      ),
      (text) => text.includes("done"),
      { timeoutMs: 10_000, intervalMs: 150 },
    );
  const tabsAtPickerOpen = await api.call("list_tabs", {});
  check(
    "note not opened by status cell click alone",
    !JSON.stringify(tabsAtPickerOpen).includes(noteRel),
    "picker-open",
  );
  const donePoint = await waitFor(
    "done option mounts",
    () => centerOf(buttonCenterExpression(`text === "done"`)),
    (point) => point !== null,
    { timeoutMs: 10_000, intervalMs: 150 },
  );
  await clickAt(donePoint);
  await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 1200))`);
  const tabsAfterPick = await api.call("list_tabs", {});
  check(
    "note tab not opened by status option click",
    !JSON.stringify(tabsAfterPick).includes(noteRel),
    "after-option-click",
  );
  const noteBytes = () => fs.readFileSync(path.join(vaultCopy, noteRel), "utf8");
  await waitFor(
    "status edit lands in host note bytes",
    noteBytes,
    (bytes) => bytes.includes("- [x] Write the spec"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check("host note flipped to done on disk", noteBytes().includes("- [x] Write the spec"), noteRel);
} finally {
  if (appliedOverride) {
    await api.cdp.send("Emulation.clearDeviceMetricsOverride").catch(() => undefined);
  }
  await pressKey("Escape", "Escape", 27).catch(() => undefined);
  if (createdPath) {
    await api.call("tab_close", { path: createdPath, force: true }).catch(() => undefined);
    fs.rmSync(path.join(vaultCopy, createdPath), { force: true });
  }
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
}

process.exitCode = report("bases.tasks-source-ux", Date.now() - started);
