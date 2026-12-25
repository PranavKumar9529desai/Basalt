import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunFolderWindowInput } from "./commands";
import type { FolderViewEntry, FolderViewResult } from "../types";

const runFolderViewWindowMock =
  vi.fn<(input: RunFolderWindowInput) => Promise<FolderViewResult>>();
const patchFolderViewMock =
  vi.fn<(input: Record<string, unknown>) => Promise<FolderViewResult>>();

vi.mock("./commands", async (importOriginal) => {
  const original = await importOriginal<typeof import("./commands")>();
  return {
    ...original,
    runFolderViewWindow: (input: RunFolderWindowInput) =>
      runFolderViewWindowMock(input),
    patchFolderView: (input: Record<string, unknown>) =>
      patchFolderViewMock(input),
  };
});

const { createFolderDataSource } = await import("./folderDataSource");
const { FOLDER_WINDOW_SIZE } = await import("./commands");

const TOTAL = 25000;

function makeEntry(index: number): FolderViewEntry {
  return {
    path: `notes/entry-${index}.md`,
    name: `entry-${index}.md`,
    is_folder: false,
    kind: "note",
    extension: "md",
    modified_ms: null,
    created_ms: null,
    size_bytes: null,
  };
}

function makePage(offset: number, count: number): FolderViewResult {
  const items = Array.from({ length: count }, (_, i) => makeEntry(offset + i));
  return {
    folder_path: "notes",
    display_name: "notes",
    state: {
      version: 1,
      layout: "cards",
      sort: { field: "name", direction: "asc" },
      folders_first: true,
      manual_order: [],
    },
    items,
    total_count: TOTAL,
    offset,
    has_more: offset + count < TOTAL,
  };
}

async function flushUntil(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !condition(); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

type DataSource = ReturnType<typeof createFolderDataSource>;

describe("folderDataSource sparse window", () => {
  let data: DataSource | null = null;

  beforeEach(() => {
    runFolderViewWindowMock.mockReset();
    runFolderViewWindowMock.mockImplementation(async (input) => {
      const count = input.count ?? FOLDER_WINDOW_SIZE;
      return makePage(input.offset, Math.min(count, TOTAL - input.offset));
    });
    patchFolderViewMock.mockReset();
    patchFolderViewMock.mockImplementation(async (input) => {
      const offset = typeof input.offset === "number" ? input.offset : 0;
      const count =
        typeof input.count === "number" ? input.count : FOLDER_WINDOW_SIZE;
      return makePage(offset, Math.min(count, TOTAL - offset));
    });
  });

  afterEach(() => {
    data?.dispose();
    data = null;
  });

  async function mount(): Promise<DataSource> {
    const created = createFolderDataSource({ folderUri: "notes", endpoints: {} as never });
    data = created;
    await flushUntil(() => created.result.get() != null);
    return created;
  }

  it("loads the first page into dense leading slots", async () => {
    const view = await mount();
    const result = view.result.get();

    expect(result?.items.length).toBe(FOLDER_WINDOW_SIZE);
    expect(view.items.get().length).toBe(FOLDER_WINDOW_SIZE);
    expect(view.items.get()[0]?.path).toBe("notes/entry-0.md");
    expect(view.items.get()[FOLDER_WINDOW_SIZE - 1]?.path).toBe(
      `notes/entry-${FOLDER_WINDOW_SIZE - 1}.md`,
    );
    expect(view.window.totalCount).toBe(TOTAL);
  });

  it("anchors a jump to offset 24000 by virtual index and evicts the first page", async () => {
    const view = await mount();
    const callsAfterLoad = runFolderViewWindowMock.mock.calls.length;

    const ensured = await view.ensureRange(24000, 24010);

    expect(ensured.complete).toBe(true);
    expect(ensured.totalCount).toBe(TOTAL);
    expect(view.window.get(24000)?.path).toBe("notes/entry-24000.md");
    expect(view.getEntryAt(24001)?.path).toBe("notes/entry-24001.md");
    expect(view.window.has(0)).toBe(false);
    expect(view.window.loadedCount).toBeLessThanOrEqual(
      5 * FOLDER_WINDOW_SIZE,
    );
    const denseItems = view.items.get();
    expect(denseItems.every((e) => e !== undefined)).toBe(true);
    expect(runFolderViewWindowMock.mock.calls.length).toBe(callsAfterLoad + 1);
    expect(runFolderViewWindowMock.mock.calls.at(-1)?.[0].offset).toBe(24000);
    await view.ensureRange(0, 10);
    expect(view.window.get(0)?.path).toBe("notes/entry-0.md");
    expect(view.window.has(24000)).toBe(false);
  });

  it("skips a fetch when the requested range is loaded", async () => {
    const view = await mount();
    await view.ensureRange(24000, 24010);
    const callsAfterJump = runFolderViewWindowMock.mock.calls.length;

    await view.ensureRange(24000, 24010);

    expect(runFolderViewWindowMock.mock.calls.length).toBe(callsAfterJump);
  });

  it("loops page fetches until a multi-page range is covered", async () => {
    const view = await mount();
    const callsAfterLoad = runFolderViewWindowMock.mock.calls.length;

    const ensured = await view.ensureRange(0, 250);

    expect(ensured.complete).toBe(true);
    expect(ensured.missingRanges).toEqual([]);
    const fetchedOffsets = runFolderViewWindowMock.mock.calls
      .slice(callsAfterLoad)
      .map((call) => call[0].offset)
      .sort((a, b) => a - b);
    expect(fetchedOffsets).toEqual([
      FOLDER_WINDOW_SIZE,
      FOLDER_WINDOW_SIZE * 2,
    ]);
    expect(view.window.get(250)?.path).toBe("notes/entry-250.md");
  });

  it("reports a failed page as missing and retries it on the next ensureRange", async () => {
    const view = await mount();
    let failedOnce = false;
    runFolderViewWindowMock.mockImplementation(async (input) => {
      if (input.offset === FOLDER_WINDOW_SIZE && !failedOnce) {
        failedOnce = true;
        throw new Error("boom");
      }
      const count = input.count ?? FOLDER_WINDOW_SIZE;
      return makePage(input.offset, Math.min(count, TOTAL - input.offset));
    });

    const first = await view.ensureRange(
      FOLDER_WINDOW_SIZE,
      FOLDER_WINDOW_SIZE + 10,
    );
    expect(first.complete).toBe(false);
    expect(first.missingRanges).toEqual([
      [FOLDER_WINDOW_SIZE, FOLDER_WINDOW_SIZE + 10],
    ]);

    const second = await view.ensureRange(
      FOLDER_WINDOW_SIZE,
      FOLDER_WINDOW_SIZE + 10,
    );
    expect(second.complete).toBe(true);
    expect(view.window.get(FOLDER_WINDOW_SIZE)?.path).toBe(
      `notes/entry-${FOLDER_WINDOW_SIZE}.md`,
    );
  });

  it("fetches the End target page on demand", async () => {
    const view = await mount();

    await view.ensureRange(TOTAL - 1, TOTAL - 1);

    expect(view.window.get(TOTAL - 1)?.path).toBe(
      `notes/entry-${TOTAL - 1}.md`,
    );
    expect(runFolderViewWindowMock.mock.calls.at(-1)?.[0].offset).toBe(
      Math.floor((TOTAL - 1) / FOLDER_WINDOW_SIZE) * FOLDER_WINDOW_SIZE,
    );
  });

  it("keeps resident entries bounded while scrolling the full 25k folder", async () => {
    const view = await mount();
    let maxResident = view.window.loadedCount;

    for (let viewport = 2000; viewport < TOTAL; viewport += 2000) {
      await view.ensureRange(viewport, viewport + FOLDER_WINDOW_SIZE - 1);
      const loaded = view.window.loadedCount;
      maxResident = Math.max(maxResident, loaded);
      expect(loaded).toBeLessThanOrEqual(5 * FOLDER_WINDOW_SIZE);
      expect(view.window.has(viewport)).toBe(true);
    }

    expect(maxResident).toBeLessThanOrEqual(5 * FOLDER_WINDOW_SIZE);
    expect(view.window.totalCount).toBe(TOTAL);
  });

  it("fetchFullOrder returns every path in order without retaining entries", async () => {
    const view = await mount();
    const loadedBefore = view.window.loadedCount;

    const paths = await view.fetchFullOrder();

    expect(paths.length).toBe(TOTAL);
    expect(paths[0]).toBe("notes/entry-0.md");
    expect(paths[TOTAL - 1]).toBe(`notes/entry-${TOTAL - 1}.md`);
    expect(view.window.loadedCount).toBe(loadedBefore);
  });

  it("persists the full order when switching to manual with a partial window", async () => {
    const view = await mount();
    expect(view.window.loadedCount).toBe(FOLDER_WINDOW_SIZE);

    await view.patch({
      sort: { field: "manual", direction: "asc" },
      manual_order: ["notes/entry-0.md"],
    });

    expect(patchFolderViewMock).toHaveBeenCalledTimes(1);
    const arg = patchFolderViewMock.mock.calls[0]![0];
    const manualOrder = arg.manual_order as string[];
    expect(manualOrder.length).toBe(TOTAL);
    expect(manualOrder[0]).toBe("notes/entry-0.md");
    expect(manualOrder[1]).toBe("notes/entry-1.md");
    expect(manualOrder[TOTAL - 1]).toBe(`notes/entry-${TOTAL - 1}.md`);
    expect(arg.sort).toEqual({ field: "manual", direction: "asc" });
  });

  it("completes a supplied partial reorder against the full order", async () => {
    const view = await mount();

    await view.patch({
      manual_order: ["notes/entry-5.md", "notes/entry-3.md"],
    });

    const arg = patchFolderViewMock.mock.calls[0]![0];
    const manualOrder = arg.manual_order as string[];
    expect(manualOrder.length).toBe(TOTAL);
    expect(manualOrder[0]).toBe("notes/entry-5.md");
    expect(manualOrder[1]).toBe("notes/entry-3.md");
    expect(manualOrder[2]).toBe("notes/entry-0.md");
    expect(new Set(manualOrder).size).toBe(TOTAL);
  });
});
