/**
 * Fixture builders and DOM interaction helpers shared by `basesBenchSpec`
 * and `folderBaseBenchSpec`.
 */
import { expectSuccess, queries } from "@workspace/platform";
import { benchTrace, frame, type MountHook } from "@workspace/benchmarks";
import { getBasesRenderSeq, waitForBasesReady } from "./benchHook";

export const BASES_DEFAULT_TIER_SIZES = [50, 200, 500];
const HEAVY_TIER_MIN = 200;
const HEAVY_COLD_WARMUP = 1;
const HEAVY_COLD_REPS = 3;
const SEED_BATCH_SIZE = 20;

export interface BasesBenchFixture {
  id: string;
  size: number;
  folderName: string;
  baseName: string;
  folderPath?: string;
  basePath?: string;
  seeded: boolean;
}

export interface FolderBaseBenchFixture {
  id: string;
  size: number;
  folderName: string;
  folderPath?: string;
  seeded: boolean;
}

export interface BasesBenchLeaf {
  path: string;
  size: number;
}

let repCounter = 0;
let activeTierId: string | null = null;
const sampledTiers = new Set<string>();

export function nextRepIndex(): number {
  return repCounter++;
}

export function coldOpenWarmupForSize(size: number): number | undefined {
  return size >= HEAVY_TIER_MIN ? HEAVY_COLD_WARMUP : undefined;
}

export function coldOpenRepsForSize(size: number): number | undefined {
  return size >= HEAVY_TIER_MIN ? HEAVY_COLD_REPS : undefined;
}

export async function resetTraceRunIfNeeded(tierId: string): Promise<void> {
  if (!benchTrace.isEnabled() || benchTrace.getWindows().length === 0) {
    sampledTiers.clear();
    repCounter = 0;
    activeTierId = null;
    if (!benchTrace.isEnabled()) await benchTrace.setEnabled(true);
  }
  if (!sampledTiers.has(tierId)) {
    if (activeTierId) {
      await benchTrace.snapshotOsMetrics(`${activeTierId}:end`).catch(() => {});
    }
    activeTierId = tierId;
    sampledTiers.add(tierId);
    await benchTrace.snapshotOsMetrics(`${tierId}:start`).catch(() => {});
  }
}

function buildBaseYaml(folderPath: string): string {
  return [
    "filters:",
    "  and:",
    `    - file.inFolder("${folderPath}")`,
    "properties:",
    "  status:",
    "    displayName: Status",
    "  priority:",
    "    displayName: Priority",
    "views:",
    "  - type: table",
    "    name: Table View",
    "    order:",
    "      - file.name",
    "      - status",
    "      - priority",
    "    sort:",
    "      - property: priority",
    "        direction: DESC",
    "      - property: file.name",
    "        direction: ASC",
    "  - type: cards",
    "    name: Cards View",
    "    order:",
    "      - file.name",
    "      - status",
    "",
  ].join("\n");
}

async function seedNoteBatch(
  entries: Array<{ parent: string; name: string; content: string }>,
): Promise<void> {
  for (let start = 0; start < entries.length; start += SEED_BATCH_SIZE) {
    const chunk = entries.slice(start, start + SEED_BATCH_SIZE);
    await Promise.all(
      chunk.map(async (entry) => {
        const created = await queries
          .create_note({ name: entry.name, parent: entry.parent })
          .then(expectSuccess);
        await queries
          .save_note({ path: created.path, content: entry.content })
          .then(expectSuccess);
      }),
    );
  }
}

export async function ensureBasesFixtureSeeded(
  h: MountHook,
  fixture: BasesBenchFixture,
): Promise<{ folderPath: string; basePath: string }> {
  if (!fixture.folderPath) {
    fixture.folderPath = await h.writeFixtureFile(`${fixture.folderName}/`, "");
  }
  if (!fixture.seeded) {
    const entries = Array.from({ length: fixture.size }, (_, i) => {
      const prefix = i % 5 === 0 ? "alpha" : "note";
      const status = i % 2 === 0 ? "open" : "active";
      const priority = (i % 5) + 1;
      return {
        parent: fixture.folderPath!,
        name: `${prefix}-${String(i).padStart(4, "0")}`,
        content: `---\nstatus: ${status}\npriority: ${priority}\n---\n# Item ${i}\n\nSummary body line for benchmark ${i}.\n`,
      };
    });
    await seedNoteBatch(entries);
    fixture.seeded = true;
  }
  if (!fixture.basePath) {
    fixture.basePath = await h.writeFixtureFile(
      fixture.baseName,
      buildBaseYaml(fixture.folderPath),
    );
  }
  return { folderPath: fixture.folderPath, basePath: fixture.basePath };
}

export async function ensureFolderFixtureSeeded(
  h: MountHook,
  fixture: FolderBaseBenchFixture,
): Promise<string> {
  if (!fixture.folderPath) {
    fixture.folderPath = await h.writeFixtureFile(`${fixture.folderName}/`, "");
  }
  if (!fixture.seeded) {
    const subCount = Math.max(2, Math.min(12, Math.floor(fixture.size * 0.12)));
    const noteCount = Math.max(1, fixture.size - subCount);
    const noteEntries = Array.from({ length: noteCount }, (_, i) => {
      const prefix = i % 5 === 0 ? "alpha" : "entry";
      return {
        parent: fixture.folderPath!,
        name: `${prefix}-${String(i).padStart(4, "0")}`,
        content: `---\npriority: ${(i % 5) + 1}\n---\n# Folder note ${i}\n\nPreview body text ${i}.\n`,
      };
    });
    await seedNoteBatch(noteEntries);

    for (let s = 0; s < subCount; s += 1) {
      const subName = `sub-${String(s).padStart(2, "0")}`;
      await queries
        .create_folder({ name: subName, parent: fixture.folderPath })
        .then(expectSuccess);
      await seedNoteBatch([
        {
          parent: `${fixture.folderPath}/${subName}`,
          name: `child-${s}-a`,
          content: `# Child ${s} A\n\nPreview content.`,
        },
        {
          parent: `${fixture.folderPath}/${subName}`,
          name: `child-${s}-b`,
          content: `# Child ${s} B\n\nPreview content.`,
        },
      ]);
    }
    fixture.seeded = true;
  }
  return fixture.folderPath;
}

export function activeBaseSection(): HTMLElement {
  const sections = document.querySelectorAll<HTMLElement>(
    'section[aria-label="Base contents"]',
  );
  const last = sections[sections.length - 1];
  if (!last) {
    throw new Error("active BasesView section not mounted");
  }
  return last;
}

function setControlledInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  );
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

export async function openMenuAndClickItem(
  trigger: HTMLElement | null,
  itemLabel: string,
): Promise<void> {
  if (!trigger) throw new Error(`menu trigger not found for ${itemLabel}`);
  trigger.click();
  await frame();
  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[role="menuitem"], [role="menuitemcheckbox"]',
    ),
  );
  const match = candidates.find((item) =>
    (item.textContent ?? "").trim().startsWith(itemLabel),
  );
  if (!match) {
    throw new Error(`menu item not found: ${itemLabel}`);
  }
  match.click();
}

export async function runSearchFilterInteraction(
  targetPath: string,
  queryText: string,
): Promise<void> {
  const root = activeBaseSection();
  let input = root.querySelector<HTMLInputElement>(
    'input[aria-label="Find in this view"]',
  );
  if (!input) {
    const searchBtn = root.querySelector<HTMLElement>(
      'button[aria-label="Search this view"]',
    );
    if (!searchBtn) throw new Error("Search this view button not found");
    searchBtn.click();
    await frame();
    input = root.querySelector<HTMLInputElement>(
      'input[aria-label="Find in this view"]',
    );
  }
  if (!input) throw new Error("Find in this view input did not open");
  const afterSeq = getBasesRenderSeq();
  const settled = waitForBasesReady(targetPath, 15_000, { afterSeq });
  setControlledInputValue(input, queryText);
  await settled;
}

export async function resetSearchFilterInteraction(
  targetPath: string,
): Promise<void> {
  const root = activeBaseSection();
  const input = root.querySelector<HTMLInputElement>(
    'input[aria-label="Find in this view"]',
  );
  if (!input) return;
  if (input.value !== "") {
    const afterSeq = getBasesRenderSeq();
    const settled = waitForBasesReady(targetPath, 15_000, { afterSeq });
    setControlledInputValue(input, "");
    await settled;
  }
  input.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );
}
