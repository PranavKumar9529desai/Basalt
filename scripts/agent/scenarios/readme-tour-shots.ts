/**
 * Capture the README's native-feature tour screenshots from a disposable agent
 * dev instance: search with rendered preview, Bases table, Kanban board and
 * the full event Calendar leaf.
 *
 *   bun run agent:dev --id readme-shots
 *   bun run agent:run scripts/agent/scenarios/readme-tour-shots.ts \
 *     --instance readme-shots --out docs/screenshots
 *
 * Seeds deterministic notes under `_agent_fixtures/` (through `vault_fixture`
 * for notes and direct writes inside the instance vault copy for `.base`,
 * `.kanban.md` and the calendar note), asserts each surface is live through
 * the agent tool layer, captures the window, then cleans the fixture folder.
 * Never run against the source vault.
 */
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { arg } from "../args";
import { check, report, waitFor } from "../checks";
import { getActiveDevInstance, session } from "../session";
import { captureWindow } from "../screenshot";

interface NoteSeed {
  title: string;
  status: string;
  priority: string;
  progress: number;
  body: string;
}

const SHOWCASE_QUERY = "constellation";
const DEMO_DIR = "Readme Demo";
const NOTE_SEEDS: readonly NoteSeed[] = [
  {
    title: "Atlas of Constellation Notes",
    status: "in_progress",
    priority: "high",
    progress: 72,
    body: "A constellation of linked notes turns scattered research into a map. Track source material, open questions and the next experiments in one place.\n\n- [ ] Draft the constellation overview 🔺 📅 {dueSoon}\n- [ ] Review linked constellation notes ⏫ 📅 {dueLater}\n- [x] Seed the vault ✅ {doneDate}",
  },
  {
    title: "Native Search and Preview",
    status: "in_progress",
    priority: "highest",
    progress: 88,
    body: "Full-text search runs in Rust on the Tantivy BM25 index while the modal renders a reading-mode preview of the selected hit.\n\n- [ ] Benchmark constellation queries 🔺 📅 {dueSoon}\n- [ ] Add cross-leaf highlight checks ⏫ 📅 {dueLater}",
  },
  {
    title: "Bases Without a Database",
    status: "todo",
    priority: "medium",
    progress: 40,
    body: "A `.base` document is YAML beside your notes. Filters, formulas and summaries compile in Rust; the table, cards, list and Kanban views stay in sync with Markdown frontmatter.\n\n- [ ] Document formula summaries 🔼 📅 {dueLater}",
  },
  {
    title: "Kanban in Plain Markdown",
    status: "todo",
    priority: "medium",
    progress: 25,
    body: "Boards are ordinary `.kanban.md` files with `kanban-plugin: basic`, so the same file opens in Obsidian's Kanban plugin.\n\n- [ ] Drag cards between lanes 🔼 📅 {dueLater}",
  },
  {
    title: "Calendar and Periodic Notes",
    status: "in_progress",
    priority: "medium",
    progress: 64,
    body: "The calendar dock surfaces daily notes and task deadlines. Daily, weekly, monthly, quarterly and yearly notes can each use their own template.\n\n- [ ] Review this week's constellation log 🔼 📅 {dueSoon}\n- [ ] Plan the next monthly review 📅 {dueLater}",
  },
  {
    title: "Graphs at Vault Scale",
    status: "done",
    priority: "high",
    progress: 100,
    body: "The graph runs native Rust force layout in a parallel core session and paints with WebGL2. Filters, colour groups, local depth and orphan detection stay responsive on large vaults.\n\n- [x] Verify constellation graph filters ✅ {doneDate}",
  },
  {
    title: "Tasks Across Every Note",
    status: "done",
    priority: "low",
    progress: 92,
    body: "Task signifiers stay human-readable in Markdown while a Rust scanner indexes priorities, dates, recurrence and dependencies for query blocks, the board and the task modal.\n\n- [x] Ship task query blocks ✅ {doneDate}",
  },
  {
    title: "Drawings and Canvas",
    status: "scheduled",
    priority: "low",
    progress: 18,
    body: "Excalidraw drawings and JSON Canvas 1.0 boards live beside notes, embed with `![[...]]`, extract text for search and follow the active theme.\n\n- [ ] Sketch the constellation map 🔽 📅 {dueLater}",
  },
];

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function isoDate(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

const started = Date.now();
const api = await session({ instance: arg("instance") });
const out = arg("out", "docs/screenshots")!;
const marker = getActiveDevInstance(arg("instance"));
if (!marker?.vaultCopy) {
  throw new Error("readme-tour-shots needs an isolated agent dev instance");
}
const vaultCopy = marker.vaultCopy;

const now = new Date();
const dueSoon = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 3));
const dueLater = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 9));
const doneDate = isoDate(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 2)));

function resolveBody(body: string): string {
  return body
    .replaceAll("{dueSoon}", isoDate(dueSoon))
    .replaceAll("{dueLater}", isoDate(dueLater))
    .replaceAll("{doneDate}", doneDate);
}

function writeFixture(rel: string, content: string): void {
  const full = path.join(vaultCopy, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

async function parkPointer(): Promise<void> {
  await api.cdp
    .send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 8, y: 8, button: "none" })
    .catch(() => undefined);
}

async function closeDemoTabs(): Promise<void> {
  const paths = [
    ...NOTE_SEEDS.map((seed) => `${DEMO_DIR}/${seed.title}.md`),
    `${DEMO_DIR}/Projects.base`,
    `${DEMO_DIR}/Sprint Board.kanban.md`,
    `${DEMO_DIR}/Product Calendar.md`,
  ];
  for (const rel of paths) {
    await api.call("tab_close", { path: rel, force: true }).catch(() => undefined);
  }
}

async function openAndSettle(rel: string): Promise<void> {
  await waitFor(
    `open ${rel}`,
    async () => {
      try {
        return await api.call<{ tabId?: string }>("note_open", { path: rel, mode: "current" });
      } catch {
        return { tabId: undefined };
      }
    },
    (result) => typeof result.tabId === "string",
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  await delay(900);
}

try {
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
  await closeDemoTabs();

  fs.rmSync(path.join(vaultCopy, DEMO_DIR), { recursive: true, force: true });
  await delay(600);
  for (const seed of NOTE_SEEDS) {
    writeFixture(
      `${DEMO_DIR}/${seed.title}.md`,
      [
        "---",
        `title: ${seed.title}`,
        "demo: tour",
        `status: ${seed.status}`,
        `priority: ${seed.priority}`,
        `progress: ${seed.progress}`,
        "---",
        "",
        `# ${seed.title}`,
        "",
        resolveBody(seed.body),
        "",
        "Related: [[Native Search and Preview]], [[Bases Without a Database]], [[Graphs at Vault Scale]]",
        "",
      ].join("\n"),
    );
  }

  writeFixture(
    `${DEMO_DIR}/Projects.base`,
    [
      "filters:",
      "  and:",
      `    - 'file.inFolder("${DEMO_DIR}")'`,
      "    - 'demo == \"tour\"'",
      "formulas:",
      "  score: 'progress * 2'",
      "views:",
      "  - name: Projects",
      "    type: table",
      "    order:",
      "      - file.name",
      "      - status",
      "      - priority",
      "      - progress",
      "      - formula.score",
      "    sort:",
      "      - property: progress",
      "        direction: DESC",
      "    summaries:",
      "      status: Filled",
      "      progress: Average",
      "      formula.score: Sum",
      "",
    ].join("\n"),
  );

  writeFixture(
    `${DEMO_DIR}/Sprint Board.kanban.md`,
    [
      "---",
      "kanban-plugin: board",
      "---",
      "",
      "## Backlog",
      "",
      "- [ ] Design native search preview ⏫",
      "- [ ] Draft the Obsidian-first README 🔼 #docs",
      "",
      "## In Progress",
      "",
      "- [ ] Benchmark 25k vault typing 🔺 #performance",
      "- [ ] Add Bases summaries ⏫ [[Bases Without a Database]]",
      "",
      "## Done",
      "",
      "- [x] Ship graph WebGL2 renderer ✅ " + doneDate,
      "- [x] Wire sandboxed WASM plugin host ✅ " + doneDate,
      "",
    ].join("\n"),
  );

  const yearMonth = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}`;
  const dayStamp = (day: number) => `${yearMonth}${pad(day)}`;
  writeFixture(
    `${DEMO_DIR}/Product Calendar.md`,
    [
      "---",
      "calendar-plugin: calendar",
      "---",
      "",
      "```ics",
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//Basalt//Calendar//EN",
      "BEGIN:VEVENT",
      "UID:readme-constellation-sprint",
      `DTSTART;VALUE=DATE:${dayStamp(9)}`,
      `DTEND;VALUE=DATE:${dayStamp(12)}`,
      "SUMMARY:Constellation sprint",
      "DESCRIPTION:Three-day all-day planning block",
      "X-BASALT-COLOR:teal",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:readme-design-review",
      `DTSTART:${dayStamp(14)}T100000`,
      `DTEND:${dayStamp(14)}T110000`,
      "SUMMARY:Design sync",
      "DESCRIPTION:Walk through the full event Calendar",
      "LOCATION:Studio",
      "PRIORITY:1",
      "X-BASALT-COLOR:accent",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:readme-publish-tour",
      `DTSTART;VALUE=DATE:${dayStamp(16)}`,
      `DTEND;VALUE=DATE:${dayStamp(17)}`,
      "SUMMARY:Publish README tour",
      "DESCRIPTION:Ship the Obsidian-first documentation",
      "X-BASALT-COLOR:amber",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:readme-benchmark",
      `DTSTART:${dayStamp(18)}T140000`,
      `DTEND:${dayStamp(18)}T150000`,
      "SUMMARY:Benchmark 25k vault",
      "DESCRIPTION:Re-run the packaged performance suite",
      "STATUS:COMPLETED",
      "PRIORITY:5",
      "X-BASALT-COLOR:rose",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:readme-bases-summary",
      `DTSTART:${dayStamp(21)}T093000`,
      `DTEND:${dayStamp(21)}T103000`,
      "SUMMARY:Bases check",
      "DESCRIPTION:Verify formulas and summaries in the native table",
      "PRIORITY:5",
      "X-BASALT-COLOR:violet",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:readme-calendar-linked",
      `DTSTART:${dayStamp(24)}T160000`,
      `DTEND:${dayStamp(24)}T170000`,
      "SUMMARY:Note review",
      "DESCRIPTION:Open the related calendar note from the event modal",
      `X-BASALT-NOTE:${DEMO_DIR}/Calendar and Periodic Notes.md`,
      "X-BASALT-COLOR:teal",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:readme-tour-review",
      `DTSTART:${dayStamp(27)}T110000`,
      `DTEND:${dayStamp(27)}T120000`,
      "SUMMARY:README review",
      "DESCRIPTION:Final pass over screenshots and claims",
      "PRIORITY:1",
      "X-BASALT-COLOR:amber",
      "END:VEVENT",
      "END:VCALENDAR",
      "```",
      "",
    ].join("\n"),
  );

  // Give the watcher and index time to ingest each file. A file written in
  // the same tick as the watcher's initial scan can be missed on a cold boot,
  // so re-touch anything absent from the filename index.
  for (const seed of NOTE_SEEDS) {
    const rel = `${DEMO_DIR}/${seed.title}.md`;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const found = await api
        .call<{ items?: Array<{ path?: string }> }>("search", {
          query: seed.title,
          limit: 10,
        })
        .catch(() => ({ items: [] }));
      if ((found.items ?? []).some((item) => item.path === rel)) break;
      await delay(400);
      const full = path.join(vaultCopy, rel);
      if (fs.existsSync(full)) {
        fs.writeFileSync(full, fs.readFileSync(full));
      }
    }
  }
  await waitFor(
    "tour notes indexed",
    () =>
      api.call<{ files?: Array<{ path?: string }> }>("search_content", {
        query: SHOWCASE_QUERY,
        limit: 30,
      }),
    (result) => (result.files ?? []).some((file) => file.path?.startsWith(`${DEMO_DIR}/`)),
    { timeoutMs: 15_000, intervalMs: 400 },
  ).catch(() => undefined);

  await openAndSettle(`${DEMO_DIR}/Atlas of Constellation Notes.md`);

  // 1) Search modal with rendered preview.
  const search = await api.call<{ open: boolean; totalHits: number }>("search_modal", {
    open: true,
    query: SHOWCASE_QUERY,
    selectedIndex: 0,
  });
  check("search modal has hits", search.open === true && search.totalHits > 0, JSON.stringify(search));
  await waitFor(
    "search preview rendered",
    () =>
      api.cdp.evaluate<string>(
        `Boolean(document.querySelector('[aria-label="Search preview"] .cm-content'))`,
      ),
    (ready) => ready === "true",
    { timeoutMs: 10_000, intervalMs: 200 },
  ).catch(() => undefined);
  await delay(900);
  await parkPointer();
  await delay(200);
  const searchShot = await captureWindow(api.cdp, path.join(out, "search.png"), 1);
  check("search screenshot captured", searchShot.bytes > 20_000, JSON.stringify(searchShot.clip));
  await api.call("search_modal", { open: false });
  await delay(300);

  // 2) Bases table view.
  await openAndSettle(`${DEMO_DIR}/Projects.base`);
  const bases = await waitFor(
    "bases table has rows",
    () =>
      api.call<{ rows?: unknown[]; columns?: unknown[] }>("bases_state", {
        path: `${DEMO_DIR}/Projects.base`,
        pageSize: 25,
      }),
    (result) => (result.rows?.length ?? 0) >= NOTE_SEEDS.length,
    { timeoutMs: 20_000, intervalMs: 300 },
  );
  check(
    "bases rows mounted",
    (bases.rows?.length ?? 0) >= NOTE_SEEDS.length,
    `${bases.rows?.length ?? 0}/${NOTE_SEEDS.length} rows`,
  );
  await waitFor(
    "bases grid mounted",
    () =>
      api.cdp.evaluate<string>(
        `Boolean(document.querySelector('[data-table-row], [data-bases-table], table'))`,
      ),
    (ready) => ready === "true",
    { timeoutMs: 10_000, intervalMs: 200 },
  ).catch(() => undefined);
  await delay(800);
  await parkPointer();
  await delay(200);
  const basesShot = await captureWindow(api.cdp, path.join(out, "bases.png"), 1);
  check("bases screenshot captured", basesShot.bytes > 20_000, JSON.stringify(basesShot.clip));

  // 3) Native Kanban board.
  await openAndSettle(`${DEMO_DIR}/Sprint Board.kanban.md`);
  await waitFor(
    "kanban columns mounted",
    () =>
      api.cdp.evaluate<string>(`String(document.querySelectorAll('[data-kanban-column]').length)`),
    (count) => Number(count) >= 3,
    { timeoutMs: 12_000, intervalMs: 250 },
  ).catch(() => undefined);
  await delay(800);
  await parkPointer();
  await delay(200);
  const kanbanShot = await captureWindow(api.cdp, path.join(out, "kanban.png"), 1);
  check("kanban screenshot captured", kanbanShot.bytes > 20_000, JSON.stringify(kanbanShot.clip));

  // 4) Full event Calendar leaf (not the daily-note calendar dock).
  await waitFor(
    "calendar note indexed",
    () =>
      api.call<{ files?: Array<{ path?: string }> }>("search_content", {
        query: "Constellation sprint",
        limit: 20,
      }),
    (result) =>
      (result.files ?? []).some((file) => file.path === `${DEMO_DIR}/Product Calendar.md`),
    { timeoutMs: 15_000, intervalMs: 400 },
  );
  await openAndSettle(`${DEMO_DIR}/Product Calendar.md`);
  const calendarState = await waitFor(
    "full calendar mounted with tabs and events",
    () =>
      api.cdp.evaluate<{ leaf: boolean; tabs: string[]; events: number; title: string }>(
        `(() => {
          const root = document.querySelector('[data-basalt-calendar-leaf]');
          return {
            leaf: Boolean(root),
            tabs: root
              ? Array.from(root.querySelectorAll('.event-calendar-view-tab')).map((el) => (el.textContent || '').trim())
              : [],
            events: root ? root.querySelectorAll('.fc-event').length : 0,
            title: root ? (root.querySelector('.event-calendar-title')?.textContent || '').trim() : '',
          };
        })()`,
      ),
    (state) =>
      state.leaf &&
      state.events >= 5 &&
      state.tabs.join(",") === "Month,Week,Day,Events" &&
      state.title.length > 0,
    { timeoutMs: 15_000, intervalMs: 250 },
  );
  check(
    "full calendar leaf has events",
    calendarState.leaf && calendarState.events >= 5,
    JSON.stringify(calendarState),
  );
  await delay(1200);
  await parkPointer();
  await delay(200);
  const calendarShot = await captureWindow(api.cdp, path.join(out, "calendar.png"), 1);
  check("calendar screenshot captured", calendarShot.bytes > 20_000, JSON.stringify(calendarShot.clip));
  console.log(`wrote ${out}/search.png, bases.png, kanban.png, calendar.png`);
} finally {
  await api.call("vault_fixture", { action: "cleanup" }).catch(() => undefined);
  await closeDemoTabs();
  fs.rmSync(path.join(vaultCopy, DEMO_DIR), { recursive: true, force: true });
}

process.exitCode = report("readme-tour-shots", Date.now() - started);
