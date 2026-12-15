import { createRequire } from "node:module";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { RunFolderWindowInput } from "../lib/commands";
import type { FolderViewEntry, FolderViewResult } from "../types";

// The desktop node project runs this suite without a DOM global, so the
// harness installs a jsdom window before loading React and the hook.
interface JsdomWindowLike {
  document: Document;
  navigator: Navigator;
  HTMLElement: typeof HTMLElement;
  Element: typeof Element;
  Node: typeof Node;
  Event: typeof Event;
  MouseEvent: typeof MouseEvent;
  KeyboardEvent: typeof KeyboardEvent;
}
const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
  JSDOM: new (html: string, options: { url: string }) => { window: JsdomWindowLike };
};
const jsdomWindow = new JSDOM("<!doctype html><html><body></body></html>", {
  url: "http://localhost/",
}).window;
for (const [name, value] of Object.entries({
  window: jsdomWindow,
  document: jsdomWindow.document,
  navigator: jsdomWindow.navigator,
  HTMLElement: jsdomWindow.HTMLElement,
  Element: jsdomWindow.Element,
  Node: jsdomWindow.Node,
  Event: jsdomWindow.Event,
  MouseEvent: jsdomWindow.MouseEvent,
  KeyboardEvent: jsdomWindow.KeyboardEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, name, {
    value,
    configurable: true,
    writable: true,
  });
}

const runFolderViewWindowMock =
  vi.fn<(input: RunFolderWindowInput) => Promise<FolderViewResult>>();
const patchFolderViewMock = vi.fn<(input: Record<string, unknown>) => Promise<FolderViewResult>>();

vi.mock("../lib/commands", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/commands")>();
  return {
    ...original,
    runFolderViewWindow: (input: RunFolderWindowInput) => runFolderViewWindowMock(input),
    patchFolderView: (input: Record<string, unknown>) => patchFolderViewMock(input),
  };
});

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

type HookResult = ReturnType<typeof import("./useFolderView").useFolderView>;

let React: typeof import("react");
let createRoot: typeof import("react-dom/client").createRoot;
let act: typeof import("react").act;
let useFolderView: typeof import("./useFolderView").useFolderView;
let FOLDER_WINDOW_SIZE: number;

beforeAll(async () => {
  React = await import("react");
  act = React.act;
  createRoot = (await import("react-dom/client")).createRoot;
  FOLDER_WINDOW_SIZE = (await import("../lib/commands")).FOLDER_WINDOW_SIZE;
  useFolderView = (await import("./useFolderView")).useFolderView;
});

interface MountedHook {
  current: () => HookResult;
  unmount: () => Promise<void>;
}

async function mountHook(): Promise<MountedHook> {
  let latest: HookResult | null = null;
  function Probe() {
    const hookResult = useFolderView("notes");
    React.useEffect(() => {
      latest = hookResult;
    });
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(Probe));
  });
  await flushUntil(() => latest?.result != null);
  return {
    current: () => latest!,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

async function flushUntil(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !condition(); i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

describe("useFolderView sparse window", () => {
  let mounted: MountedHook | null = null;

  beforeEach(() => {
    runFolderViewWindowMock.mockReset();
    runFolderViewWindowMock.mockImplementation(async (input) => {
      const count = input.count ?? FOLDER_WINDOW_SIZE;
      return makePage(input.offset, Math.min(count, TOTAL - input.offset));
    });
    patchFolderViewMock.mockReset();
    patchFolderViewMock.mockImplementation(async (input) => {
      const offset = typeof input.offset === "number" ? input.offset : 0;
      const count = typeof input.count === "number" ? input.count : FOLDER_WINDOW_SIZE;
      return makePage(offset, Math.min(count, TOTAL - offset));
    });
  });

  afterEach(async () => {
    await mounted?.unmount();
    mounted = null;
  });

  it("loads the first page into dense leading slots", async () => {
    mounted = await mountHook();
    const { result, items } = mounted.current();

    expect(result?.items.length).toBe(FOLDER_WINDOW_SIZE);
    expect(items.length).toBe(FOLDER_WINDOW_SIZE);
    expect(items[0]?.path).toBe("notes/entry-0.md");
    expect(items[FOLDER_WINDOW_SIZE - 1]?.path).toBe(
      `notes/entry-${FOLDER_WINDOW_SIZE - 1}.md`,
    );
    expect(mounted.current().window.totalCount).toBe(TOTAL);
  });

  it("anchors a jump to offset 24000 by virtual index and evicts the first page", async () => {
    mounted = await mountHook();
    const callsAfterLoad = runFolderViewWindowMock.mock.calls.length;

    let ensured: Awaited<ReturnType<HookResult["ensureRange"]>> | null = null;
    await act(async () => {
      ensured = await mounted!.current().ensureRange(24000, 24010);
    });

    expect(ensured!.complete).toBe(true);
    expect(ensured!.totalCount).toBe(TOTAL);
    expect(mounted.current().window.get(24000)?.path).toBe("notes/entry-24000.md");
    expect(mounted.current().getEntryAt(24001)?.path).toBe("notes/entry-24001.md");
    // Eviction: the first page is outside the retained band around 24000.
    expect(mounted.current().window.has(0)).toBe(false);
    expect(mounted.current().window.loadedCount).toBeLessThanOrEqual(5 * FOLDER_WINDOW_SIZE);
    // Dense items is the bounded resident projection, still hole-free.
    const denseItems = mounted.current().items;
    expect(denseItems.every((e) => e !== undefined)).toBe(true);
    expect(runFolderViewWindowMock.mock.calls.length).toBe(callsAfterLoad + 1);
    expect(runFolderViewWindowMock.mock.calls.at(-1)?.[0].offset).toBe(24000);
    // Scrolling back refetches the evicted first page on demand.
    await act(async () => {
      await mounted!.current().ensureRange(0, 10);
    });
    expect(mounted.current().window.get(0)?.path).toBe("notes/entry-0.md");
    expect(mounted.current().window.has(24000)).toBe(false);
  });

  it("skips a fetch when the requested range is loaded", async () => {
    mounted = await mountHook();
    await act(async () => {
      await mounted!.current().ensureRange(24000, 24010);
    });
    const callsAfterJump = runFolderViewWindowMock.mock.calls.length;

    await act(async () => {
      await mounted!.current().ensureRange(24000, 24010);
    });

    expect(runFolderViewWindowMock.mock.calls.length).toBe(callsAfterJump);
  });

  it("loops page fetches until a multi-page range is covered", async () => {
    mounted = await mountHook();
    const callsAfterLoad = runFolderViewWindowMock.mock.calls.length;

    let ensured: Awaited<ReturnType<HookResult["ensureRange"]>> | null = null;
    await act(async () => {
      ensured = await mounted!.current().ensureRange(0, 250);
    });

    expect(ensured!.complete).toBe(true);
    expect(ensured!.missingRanges).toEqual([]);
    const fetchedOffsets = runFolderViewWindowMock.mock.calls
      .slice(callsAfterLoad)
      .map((call) => call[0].offset)
      .sort((a, b) => a - b);
    expect(fetchedOffsets).toEqual([FOLDER_WINDOW_SIZE, FOLDER_WINDOW_SIZE * 2]);
    expect(mounted.current().window.get(250)?.path).toBe("notes/entry-250.md");
  });

  it("reports a failed page as missing and retries it on the next ensureRange", async () => {
    mounted = await mountHook();
    let failedOnce = false;
    runFolderViewWindowMock.mockImplementation(async (input) => {
      if (input.offset === FOLDER_WINDOW_SIZE && !failedOnce) {
        failedOnce = true;
        throw new Error("boom");
      }
      const count = input.count ?? FOLDER_WINDOW_SIZE;
      return makePage(input.offset, Math.min(count, TOTAL - input.offset));
    });

    let first: Awaited<ReturnType<HookResult["ensureRange"]>> | null = null;
    await act(async () => {
      first = await mounted!.current().ensureRange(FOLDER_WINDOW_SIZE, FOLDER_WINDOW_SIZE + 10);
    });
    expect(first!.complete).toBe(false);
    expect(first!.missingRanges).toEqual([[FOLDER_WINDOW_SIZE, FOLDER_WINDOW_SIZE + 10]]);

    let second: Awaited<ReturnType<HookResult["ensureRange"]>> | null = null;
    await act(async () => {
      second = await mounted!.current().ensureRange(FOLDER_WINDOW_SIZE, FOLDER_WINDOW_SIZE + 10);
    });
    expect(second!.complete).toBe(true);
    expect(mounted.current().window.get(FOLDER_WINDOW_SIZE)?.path).toBe(
      `notes/entry-${FOLDER_WINDOW_SIZE}.md`,
    );
  });

  it("fetches the End target page on demand", async () => {
    mounted = await mountHook();

    await act(async () => {
      await mounted!.current().ensureRange(TOTAL - 1, TOTAL - 1);
    });

    expect(mounted.current().window.get(TOTAL - 1)?.path).toBe(`notes/entry-${TOTAL - 1}.md`);
    expect(runFolderViewWindowMock.mock.calls.at(-1)?.[0].offset).toBe(
      Math.floor((TOTAL - 1) / FOLDER_WINDOW_SIZE) * FOLDER_WINDOW_SIZE,
    );
  });

  it("keeps resident entries bounded while scrolling the full 25k folder", async () => {
    mounted = await mountHook();
    let maxResident = mounted.current().window.loadedCount;

    for (let viewport = 2000; viewport < TOTAL; viewport += 2000) {
      await act(async () => {
        await mounted!.current().ensureRange(viewport, viewport + FOLDER_WINDOW_SIZE - 1);
      });
      const loaded = mounted.current().window.loadedCount;
      maxResident = Math.max(maxResident, loaded);
      expect(loaded).toBeLessThanOrEqual(5 * FOLDER_WINDOW_SIZE);
      expect(mounted.current().window.has(viewport)).toBe(true);
    }

    expect(maxResident).toBeLessThanOrEqual(5 * FOLDER_WINDOW_SIZE);
    expect(mounted.current().window.totalCount).toBe(TOTAL);
  });

  it("fetchFullOrder returns every path in order without retaining entries", async () => {
    mounted = await mountHook();
    const loadedBefore = mounted.current().window.loadedCount;

    let paths: string[] = [];
    await act(async () => {
      paths = await mounted!.current().fetchFullOrder();
    });

    expect(paths.length).toBe(TOTAL);
    expect(paths[0]).toBe("notes/entry-0.md");
    expect(paths[TOTAL - 1]).toBe(`notes/entry-${TOTAL - 1}.md`);
    // Chunk entries were discarded: residency did not grow.
    expect(mounted.current().window.loadedCount).toBe(loadedBefore);
  });

  it("persists the full order when switching to manual with a partial window", async () => {
    mounted = await mountHook();
    // Only the first page is resident; the supplied order is that subset.
    expect(mounted.current().window.loadedCount).toBe(FOLDER_WINDOW_SIZE);

    await act(async () => {
      await mounted!.current().patch({
        sort: { field: "manual", direction: "asc" },
        manual_order: ["notes/entry-0.md"],
      });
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
    mounted = await mountHook();

    await act(async () => {
      await mounted!.current().patch({
        manual_order: ["notes/entry-5.md", "notes/entry-3.md"],
      });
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
