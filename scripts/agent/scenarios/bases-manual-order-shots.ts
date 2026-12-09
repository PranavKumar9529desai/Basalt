/**
 * Manual order by row key (issue #371): a tasks-source base where two tasks
 * in one note hold distinct manual positions, captured before and after a
 * reload, plus a folder base whose legacy child-name manual order migrates
 * to row keys on load. Payload assertions run alongside every capture.
 *
 *   bun run agent:dev
 *   bun run agent:run scripts/agent/scenarios/bases-manual-order-shots.ts
 *
 * Requires an isolated agent dev instance (`bun run agent:dev`); note
 * fixtures are seeded through `vault_fixture`. Base documents (the tasks
 * base here and the folder backing base below) arrive via direct writes
 * into the instance vault copy for the `create_note` reason documented
 * in `bases-editor-shots.ts`: `vault_fixture` seeds notes through
 * `create_note`, which appends `.md` to any name not ending in `.md`, so
 * the tool has no `.base` writing path. The writes target only
 * `marker.vaultCopy/_agent_fixtures/` — the disposable copy the dev
 * instance opened, created from the source vault at launch — and the
 * `bases_state` payload waits in this scenario prove the instance serves
 * each written document before captures. Cleanup runs through
 * `vault_fixture`, whose `cleanup` action trashes the whole
 * `_agent_fixtures/` folder, written base documents included.
 */
import fs from "node:fs";
import path from "node:path";
import { arg } from "../args";
import { check, equal, report, waitFor } from "../checks";
import { resolveArtifactPath } from "../instance";
import { captureWindow } from "../screenshot";
import { getActiveDevInstance, session } from "../session";

interface BasesRow {
  path: string;
  row_id?: string;
}

interface BasesPayload {
  rows?: BasesRow[];
  manual_order?: string[];
}

const started = Date.now();
const api = await session();
const marker = getActiveDevInstance();
if (!marker?.vaultCopy) {
  throw new Error("bases-manual-order-shots needs a dev instance (bun run agent:dev)");
}
const fixtureDir = path.join(marker.vaultCopy, "_agent_fixtures");
const tasksBaseRel = "_agent_fixtures/manual-order-tasks.base";
const folderUri = "folder://_agent_fixtures";
const alphaRel = "_agent_fixtures/manual-order-alpha.md";
const betaRel = "_agent_fixtures/manual-order-beta.md";
const expectedTaskIds = [`${alphaRel}#2`, `${alphaRel}#1`];
const expectedFolderPaths = [betaRel, alphaRel];
const expectedFolderManualOrder = [betaRel, alphaRel];

const outBefore =
  arg("out-tasks-before") || resolveArtifactPath("bases-manual-order-tasks-before.png");
const outAfter =
  arg("out-tasks-after") || resolveArtifactPath("bases-manual-order-tasks-after.png");
const outFolder =
  arg("out-folder") || resolveArtifactPath("bases-manual-order-folder.png");

async function basesState(pathArg: string): Promise<BasesPayload> {
  return api.call<BasesPayload>("bases_state", { path: pathArg, pageSize: 50 });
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

try {
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "manual-order-alpha",
    // Tasks start at line 1 so their row keys are #1/#2/#3.
    content: "- [ ] Alpha first\n- [ ] Alpha second\n- [x] Alpha third\n# Manual order alpha\n",
  });
  await api.call("vault_fixture", {
    action: "seed",
    preset: "custom",
    name: "manual-order-beta",
    content: "- [ ] Beta first\n# Manual order beta\n",
  });

  fs.mkdirSync(fixtureDir, { recursive: true });
  fs.writeFileSync(
    path.join(marker.vaultCopy, tasksBaseRel),
    [
      "source: tasks",
      "views:",
      "  - name: Manual tasks",
      "    type: table",
      "    sort:",
      "      - property: manual",
      "        direction: ASC",
      "    manualOrder:",
      `      - ${alphaRel}#2`,
      `      - ${alphaRel}#1`,
      "    order:",
      "      - file.name",
      "      - description",
      "",
    ].join("\n"),
  );

  const before = await waitFor(
    "tasks payload orders alpha tasks by row key",
    () => basesState(tasksBaseRel),
    (payload) =>
      (payload.rows ?? [])
        .slice(0, 2)
        .map((row) => row.row_id)
        .join("|") === expectedTaskIds.join("|"),
    { timeoutMs: 10_000, intervalMs: 250 },
  );
  equal(
    "tasks payload manual_order echoes row keys",
    before.manual_order,
    expectedTaskIds,
  );
  const betaHit = await waitFor(
    "untracked beta task present in payload",
    () =>
      api.call<BasesPayload>("bases_state", {
        path: tasksBaseRel,
        pageSize: 50,
        search: "Beta first",
      }),
    (payload) => (payload.rows ?? []).some((row) => row.row_id === `${betaRel}#1`),
    { timeoutMs: 10_000, intervalMs: 250 },
  );
  check(
    "untracked beta task is present after tracked rows",
    (betaHit.rows ?? []).some((row) => row.row_id === `${betaRel}#1`),
    JSON.stringify((betaHit.rows ?? []).map((row) => row.row_id)),
  );

  await openAndSettle(tasksBaseRel);
  const shotBefore = await captureWindow(api.cdp, outBefore, 2);
  check("tasks before-reload capture written", shotBefore.bytes > 10_000, outBefore);
  console.log(`wrote ${shotBefore.path} (${shotBefore.bytes} B)`);

  // Reload: close the tab and reopen the same persisted base.
  await api.call("tab_close", { path: tasksBaseRel, force: true });
  const after = await waitFor(
    "reloaded tasks payload keeps manual order",
    () => basesState(tasksBaseRel),
    (payload) =>
      (payload.rows ?? [])
        .slice(0, 2)
        .map((row) => row.row_id)
        .join("|") === expectedTaskIds.join("|"),
    { timeoutMs: 10_000, intervalMs: 250 },
  );
  equal("reloaded manual_order is format-stable", after.manual_order, expectedTaskIds);

  await openAndSettle(tasksBaseRel);
  const shotAfter = await captureWindow(api.cdp, outAfter, 2);
  check("tasks after-reload capture written", shotAfter.bytes > 10_000, outAfter);
  console.log(`wrote ${shotAfter.path} (${shotAfter.bytes} B)`);

  // Folder view post-migration: legacy child names in the backing base
  // resolve to row keys, deleted entries drop, order unchanged in effect.
  fs.writeFileSync(
    path.join(fixtureDir, "_agent_fixtures.base"),
    [
      "views:",
      "  - name: Default view",
      "    type: cards",
      "    sort:",
      "      - property: manual",
      "        direction: ASC",
      "    manualOrder:",
      "      - manual-order-beta.md",
      "      - gone.md",
      "      - manual-order-alpha.md",
      "",
    ].join("\n"),
  );

  const folder = await waitFor(
    "folder payload migrates legacy names to row keys",
    () => basesState(folderUri),
    (payload) =>
      JSON.stringify(payload.manual_order) === JSON.stringify(expectedFolderManualOrder),
    { timeoutMs: 10_000, intervalMs: 250 },
  );
  equal(
    "folder rows keep migrated arrangement",
    (folder.rows ?? []).slice(0, 2).map((row) => row.path),
    expectedFolderPaths,
  );

  await openAndSettle(folderUri);
  const shotFolder = await captureWindow(api.cdp, outFolder, 2);
  check("folder post-migration capture written", shotFolder.bytes > 10_000, outFolder);
  console.log(`wrote ${shotFolder.path} (${shotFolder.bytes} B)`);
} finally {
  await api.call("tab_close", { path: tasksBaseRel, force: true }).catch(() => undefined);
  await api.call("tab_close", { path: folderUri, force: true }).catch(() => undefined);
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
}

process.exitCode = report("bases.manual-order-shots", Date.now() - started);
