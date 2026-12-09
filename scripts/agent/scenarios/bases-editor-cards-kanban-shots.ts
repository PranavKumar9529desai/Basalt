/**
 * Cards/Kanban on the PropertyEditor seam (issue #373): a grouped files base
 * in Cards, a grouped tasks base in Kanban, and a grouped files base in
 * Table. Dragging a card onto the `done` group writes the typed value
 * `done` — never the group identity `string:done` — for a file row and for
 * a task row alike; dragging a Table row onto the `todo` group header writes
 * `todo` through the same controller seam. All are read back through
 * `bases_state`. The pre-drop
 * cards capture proves the card surface carries only the seeded properties.
 *   bun run agent:dev
 *   bun run agent:run scripts/agent/scenarios/bases-editor-cards-kanban-shots.ts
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
  group?: string | null;
  line_description?: string;
  cells?: Record<string, CellText | undefined>;
}

interface BasesGroup {
  id: string;
  label: string;
  key?: CellText;
}

interface BasesPayload {
  rows?: BasesRow[];
  groups?: BasesGroup[];
  columns?: Array<{ id: string }>;
}

const started = Date.now();
const api = await session();
const marker = getActiveDevInstance();
if (!marker?.vaultCopy) {
  throw new Error("bases-editor-cards-kanban-shots needs a dev instance (bun run agent:dev)");
}
const fixtureDir = path.join(marker.vaultCopy, "_agent_fixtures");
const cardsBaseRel = "_agent_fixtures/cards-kanban-cards.base";
const kanbanBaseRel = "_agent_fixtures/cards-kanban-kanban.base";
const tableBaseRel = "_agent_fixtures/cards-kanban-table.base";
const fileRel = "_agent_fixtures/cards-kanban-file.md";
const taskNoteRel = "_agent_fixtures/cards-kanban-tasks.md";

const outCards =
  arg("out-cards") || resolveArtifactPath("bases-editor-cards-kanban-cards.png");
const outCardsPost =
  arg("out-cards-post") || resolveArtifactPath("bases-editor-cards-kanban-cards-post.png");
const outKanban =
  arg("out-kanban") || resolveArtifactPath("bases-editor-cards-kanban-kanban.png");
const outTable =
  arg("out-table") || resolveArtifactPath("bases-editor-cards-kanban-table.png");

async function basesState(pathArg: string): Promise<BasesPayload> {
  return api.call<BasesPayload>("bases_state", { path: pathArg, pageSize: 100 });
}

async function captureWithRetry(outPath: string, label: string) {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await captureWindow(api.cdp, outPath, 2);
    } catch (err) {
      lastError = err;
      await api.cdp.evaluate(`new Promise((r) => setTimeout(() => r(true), 1500))`);
    }
  }
  throw new Error(`bases-editor-cards-kanban-shots: ${label} capture failed: ${String(lastError)}`);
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

function rowStatus(payload: BasesPayload, predicate: (row: BasesRow) => boolean): string | undefined {
  return payload.rows?.find(predicate)?.cells?.status?.value;
}

function hasIdentityValue(payload: BasesPayload): boolean {
  return (payload.rows ?? []).some((row) =>
    Object.values(row.cells ?? {}).some((cell) => cell?.value?.includes("string:")),
  );
}

async function waitForDragMount(sourceExpr: string, targetExpr: string, label: string): Promise<void> {
  await waitFor(
    `${label} drag source and target mount`,
    () =>
      api.cdp.evaluate<boolean>(
        `(() => Boolean((${sourceExpr}) && (${targetExpr})))()`,
      ),
    (found) => found,
    { timeoutMs: 15_000, intervalMs: 250 },
  );
}

async function dragCardTo(sourceExpr: string, targetExpr: string, label: string): Promise<void> {
  await waitForDragMount(sourceExpr, targetExpr, label);
  const result = await api.cdp.evaluate<string>(`(() => {
    const source = (${sourceExpr});
    const target = (${targetExpr});
    if (!source || !target) return "missing";
    const dataTransfer = new DataTransfer();
    source.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }));
    target.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer }));
    target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
    return dataTransfer.getData("text/basalt-row-path");
  })()`);
  check(`${label} dragstart stamps the row path`, result !== "missing" && result !== "", result);
}

const doneFileRel = "_agent_fixtures/cards-kanban-done-file.md";
const fileCardCell = `document.querySelector('[data-note-card="${fileRel}"]')?.closest("[data-grid-card-key]")`;
const tableDoneRow = `document.querySelector('[data-table-row="${doneFileRel}"]')`;
const todoGroupHeader = `document.querySelector('[data-base-group="string:todo"]')`;
const doneGroupHeader = `document.querySelector('[data-base-group="string:done"]')`;
const taskCard = `[...document.querySelectorAll("[data-kanban-column] button")].find((el) => (el.textContent ?? "").includes("Drag task card"))`;
const doneKanbanColumn = `document.querySelector('[data-kanban-column="string:done"]')`;

try {
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "cards-kanban-file",
    content: ["---", "status: todo", "---", "# Cards kanban file", ""].join("\n"),
  });
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "cards-kanban-done-file",
    content: ["---", "status: done", "---", "# Cards kanban done file", ""].join("\n"),
  });
  // Stays at todo so the todo group exists for the Table header drag after
  // the other file rows have been dropped onto done.
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "cards-kanban-todo-file",
    content: ["---", "status: todo", "---", "# Cards kanban todo file", ""].join("\n"),
  });
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "cards-kanban-tasks",
    content: ["# Cards kanban tasks", "- [ ] Drag task card", "- [x] Already done task", ""].join("\n"),
  });

  fs.mkdirSync(fixtureDir, { recursive: true });
  const groupedView = (name: string, type: string) => [
    "views:",
    `  - name: ${name}`,
    `    type: ${type}`,
    "    groupBy:",
    "      property: status",
    "      direction: ASC",
    "    order:",
    "      - file.name",
    "      - status",
    "",
  ];
  fs.writeFileSync(
    path.join(marker.vaultCopy, cardsBaseRel),
    [...groupedView("Cards grouped", "cards"), `filters:\n  and:\n    - 'file.inFolder("_agent_fixtures")'`, ""].join("\n"),
  );
  fs.writeFileSync(
    path.join(marker.vaultCopy, tableBaseRel),
    [...groupedView("Table grouped", "table"), `filters:\n  and:\n    - 'file.inFolder("_agent_fixtures")'`, ""].join("\n"),
  );
  fs.writeFileSync(
    path.join(marker.vaultCopy, kanbanBaseRel),
    [
      "source: tasks",
      "views:",
      "  - name: Kanban grouped",
      "    type: kanban",
      "    groupBy:",
      "      property: status",
      "      direction: ASC",
      "    order:",
      "      - description",
      "      - status",
      `filters:\n  and:\n    - 'file.inFolder("_agent_fixtures")'`,
      "",
    ].join("\n"),
  );

  const before = await waitFor(
    "files payload carries the seeded todo file and the done group",
    () => basesState(cardsBaseRel),
    (payload) =>
      rowStatus(payload, (row) => row.path === fileRel) === "todo" &&
      (payload.groups ?? []).some((group) => group.id === "string:done"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  equal("file row starts at todo", rowStatus(before, (row) => row.path === fileRel), "todo");
  const cardColumns = (before.columns ?? []).map((column) => column.id).filter((id) => id !== "file.mtime");
  equal("cards payload columns are only the seeded properties", cardColumns, ["file.name", "status"]);

  await openAndSettle(cardsBaseRel);
  await waitForDragMount(fileCardCell, doneGroupHeader, "cards");

  // Card surface check before the drop: only seeded props on the card.
  const cardProps = await api.cdp.evaluate<string>(
    `JSON.stringify([...document.querySelectorAll("[data-card-prop]")].map((el) => el.getAttribute("data-card-prop")))`,
  );
  const cardPropIds = (JSON.parse(cardProps) as string[]).filter(Boolean);
  check(
    "card surface shows no properties beyond the seeded status",
    cardPropIds.every((id) => id === "status"),
    cardProps,
  );

  const cardsShot = await captureWithRetry(outCards, "cards");
  check("cards capture written", cardsShot.bytes > 10_000, outCards);
  console.log(`wrote ${cardsShot.path} (${cardsShot.bytes} B)`);

  await dragCardTo(fileCardCell, doneGroupHeader, "cards");

  // run_base serves a watcher-invalidated cache that lags the drop, so the
  // mutated file is the fast truth; the query surface is polled after it.
  await waitFor(
    "dropped file status lands in the fixture note",
    () => fs.readFileSync(path.join(marker.vaultCopy, fileRel), "utf8"),
    (bytes) => bytes.includes("status: done"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check(
    "fixture file carries the typed value",
    fs.readFileSync(path.join(marker.vaultCopy, fileRel), "utf8").includes("status: done"),
    fileRel,
  );

  // The mutator write can land inside the cached candidate fingerprint
  // (same size, same mtime second); touch the file so the query sync sees it.
  const touchedAt = new Date(Date.now() + 5_000);
  fs.utimesSync(path.join(marker.vaultCopy, fileRel), touchedAt, touchedAt);

  const afterFile = await waitFor(
    "file row reads back done after the card drop",
    () => basesState(cardsBaseRel),
    (payload) => rowStatus(payload, (row) => row.path === fileRel) === "done",
    { timeoutMs: 30_000, intervalMs: 500 },
  );
  equal("file row status is the typed value done", rowStatus(afterFile, (row) => row.path === fileRel), "done");
  check("no group identity reached the file rows", !hasIdentityValue(afterFile), fileRel);

  const cardsPostShot = await captureWithRetry(outCardsPost, "cards-post");
  check("post-drop cards capture written", cardsPostShot.bytes > 10_000, outCardsPost);
  console.log(`wrote ${cardsPostShot.path} (${cardsPostShot.bytes} B)`);

  const taskBefore = await waitFor(
    "tasks payload carries the todo task and the done group",
    () => basesState(kanbanBaseRel),
    (payload) =>
      rowStatus(payload, (row) => (row.line_description ?? row.cells?.description?.value) === "Drag task card") === "todo" &&
      (payload.groups ?? []).some((group) => group.id === "string:done"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  equal(
    "task row starts at todo",
    rowStatus(taskBefore, (row) => (row.line_description ?? row.cells?.description?.value) === "Drag task card"),
    "todo",
  );

  await openAndSettle(kanbanBaseRel);
  await dragCardTo(taskCard, doneKanbanColumn, "kanban");

  await waitFor(
    "dropped task line lands in the fixture note",
    () => fs.readFileSync(path.join(marker.vaultCopy, taskNoteRel), "utf8"),
    (bytes) => bytes.includes("- [x] Drag task card"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check(
    "fixture task line flipped to done",
    fs.readFileSync(path.join(marker.vaultCopy, taskNoteRel), "utf8").includes("- [x] Drag task card"),
    taskNoteRel,
  );

  const taskTouchedAt = new Date(Date.now() + 5_000);
  fs.utimesSync(path.join(marker.vaultCopy, taskNoteRel), taskTouchedAt, taskTouchedAt);

  const afterTask = await waitFor(
    "task row reads back done after the kanban drop",
    () => basesState(kanbanBaseRel),
    (payload) =>
      rowStatus(payload, (row) => (row.line_description ?? row.cells?.description?.value) === "Drag task card") === "done",
    { timeoutMs: 30_000, intervalMs: 500 },
  );
  equal(
    "task row status is the typed value done",
    rowStatus(afterTask, (row) => (row.line_description ?? row.cells?.description?.value) === "Drag task card"),
    "done",
  );
  check("no group identity reached the task rows", !hasIdentityValue(afterTask), taskNoteRel);

  const kanbanShot = await captureWithRetry(outKanban, "kanban");
  check("post-drop kanban capture written", kanbanShot.bytes > 10_000, outKanban);
  console.log(`wrote ${kanbanShot.path} (${kanbanShot.bytes} B)`);

  await openAndSettle(tableBaseRel);
  await waitFor(
    "table payload shows the dropped file row at done",
    () => basesState(tableBaseRel),
    (payload) => rowStatus(payload, (row) => row.path === fileRel) === "done",
    { timeoutMs: 30_000, intervalMs: 500 },
  );
  // Table group-header drag (the controller/TableBody path): the done file
  // row drops onto the todo header and must land as the typed value `todo`.
  await dragCardTo(tableDoneRow, todoGroupHeader, "table");
  await waitFor(
    "dropped table row status lands in the fixture note",
    () => fs.readFileSync(path.join(marker.vaultCopy, doneFileRel), "utf8"),
    (bytes) => bytes.includes("status: todo"),
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check(
    "fixture done-file carries the typed value todo",
    fs.readFileSync(path.join(marker.vaultCopy, doneFileRel), "utf8").includes("status: todo"),
    doneFileRel,
  );
  const tableTouchedAt = new Date(Date.now() + 5_000);
  fs.utimesSync(path.join(marker.vaultCopy, doneFileRel), tableTouchedAt, tableTouchedAt);
  const afterTable = await waitFor(
    "table row reads back todo after the header drop",
    () => basesState(tableBaseRel),
    (payload) => rowStatus(payload, (row) => row.path === doneFileRel) === "todo",
    { timeoutMs: 30_000, intervalMs: 500 },
  );
  equal(
    "table row status is the typed value todo",
    rowStatus(afterTable, (row) => row.path === doneFileRel),
    "todo",
  );
  check("no group identity reached the table rows", !hasIdentityValue(afterTable), doneFileRel);

  const tableShot = await captureWithRetry(outTable, "table");
  check("post-drop table capture written", tableShot.bytes > 10_000, outTable);
  console.log(`wrote ${tableShot.path} (${tableShot.bytes} B)`);

  const audit = await api.call<{ mounted: boolean; ok: boolean; counts: Record<string, number> }>(
    "layout_audit",
    { surface: "workspace" },
  );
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
  await api.call("tab_close", { path: cardsBaseRel, force: true }).catch(() => undefined);
  await api.call("tab_close", { path: kanbanBaseRel, force: true }).catch(() => undefined);
  await api.call("tab_close", { path: tableBaseRel, force: true }).catch(() => undefined);
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
}

process.exitCode = report("bases.editor-cards-kanban-shots", Date.now() - started);
