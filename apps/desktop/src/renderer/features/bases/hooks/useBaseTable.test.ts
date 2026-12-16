import { createRequire } from "node:module";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { RunBaseWindowArgs } from "../lib/commands";
import type { BaseResult, BaseRow } from "../types";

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
  JSDOM: new (
    html: string,
    options: { url: string },
  ) => { window: JsdomWindowLike };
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

const runBaseWindowMock =
  vi.fn<(args: RunBaseWindowArgs) => Promise<BaseResult>>();

vi.mock("../lib/commands", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/commands")>();
  return {
    ...original,
    runBaseWindow: (args: RunBaseWindowArgs) => runBaseWindowMock(args),
  };
});

const TOTAL = 25000;

function makeRow(index: number): BaseRow {
  return { path: `notes/row-${index}.md`, cells: {}, group: null };
}

function makePage(offset: number, count: number): BaseResult {
  const rows = Array.from({ length: count }, (_, i) => makeRow(offset + i));
  return {
    view: "table",
    view_state: {},
    view_type: "table",
    view_data: {},
    source: "files",
    views: ["table"],
    columns: [],
    properties: [],
    identity_property: "file.name",
    base_backlinks: 0,
    rows,
    summaries: {},
    groups: [],
    errors: [],
    total: TOTAL,
    available: TOTAL,
    shown: rows.length,
    offset,
    page: 0,
    page_size: count,
    has_more: offset + count < TOTAL,
    truncated: false,
  } as unknown as BaseResult;
}

type HookResult = ReturnType<typeof import("./useBaseTable").useBaseTable>;

let React: typeof import("react");
let createRoot: typeof import("react-dom/client").createRoot;
let act: typeof import("react").act;
let useBaseTable: typeof import("./useBaseTable").useBaseTable;
let BASE_WINDOW_SIZE: number;

beforeAll(async () => {
  React = await import("react");
  act = React.act;
  createRoot = (await import("react-dom/client")).createRoot;
  const hookModule = await import("./useBaseTable");
  BASE_WINDOW_SIZE = hookModule.BASE_WINDOW_SIZE;
  useBaseTable = hookModule.useBaseTable;
});

interface MountedHook {
  current: () => HookResult;
  unmount: () => Promise<void>;
}

async function mountHook(): Promise<MountedHook> {
  let latest: HookResult | null = null;
  function Probe() {
    const hookResult = useBaseTable(
      { id: "tab-1", path: "test.base", title: "test" } as Parameters<
        typeof useBaseTable
      >[0],
      "",
    );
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

describe("useBaseTable sparse window", () => {
  let mounted: MountedHook | null = null;

  beforeEach(() => {
    runBaseWindowMock.mockReset();
    runBaseWindowMock.mockImplementation(async (args) =>
      makePage(args.offset, Math.min(args.count, TOTAL - args.offset)),
    );
  });

  afterEach(async () => {
    await mounted?.unmount();
    mounted = null;
  });

  it("loads the first page into dense leading slots", async () => {
    mounted = await mountHook();
    const { result } = mounted.current();

    expect(result?.rows.length).toBe(BASE_WINDOW_SIZE);
    expect(result?.rows[0]?.path).toBe("notes/row-0.md");
    expect(result?.rows[BASE_WINDOW_SIZE - 1]?.path).toBe(
      `notes/row-${BASE_WINDOW_SIZE - 1}.md`,
    );
    expect(mounted.current().window.totalCount).toBe(TOTAL);
  });

  it("anchors a jump to offset 24000 and preserves the first page", async () => {
    mounted = await mountHook();
    const callsAfterLoad = runBaseWindowMock.mock.calls.length;

    await act(async () => {
      mounted!.current().ensureRange(24000, 24010);
    });
    await flushUntil(() => mounted!.current().window.has(24000));

    const sparseRows = mounted.current().sparseRows;
    expect(sparseRows[0]?.path).toBe("notes/row-0.md");
    expect(sparseRows[119]?.path).toBe("notes/row-119.md");
    expect(120 in sparseRows).toBe(false);
    expect(sparseRows[120]).toBeUndefined();
    expect(sparseRows[24000]?.path).toBe("notes/row-24000.md");
    expect(sparseRows[24001]?.path).toBe("notes/row-24001.md");
    expect(sparseRows.length).toBe(24000 + BASE_WINDOW_SIZE);
    expect(mounted.current().window.get(24000)?.path).toBe(
      "notes/row-24000.md",
    );
    // Dense result.rows remains hole-free for dense-array consumers.
    const denseRows = mounted.current().result!.rows;
    expect(denseRows.every((r) => r !== undefined)).toBe(true);
    expect(denseRows.length).toBe(BASE_WINDOW_SIZE * 2);
    expect(runBaseWindowMock.mock.calls.length).toBe(callsAfterLoad + 1);
    expect(runBaseWindowMock.mock.calls.at(-1)?.[0].offset).toBe(24000);
  });

  it("skips a fetch when the requested range is loaded", async () => {
    mounted = await mountHook();
    await act(async () => {
      mounted!.current().ensureRange(24000, 24010);
    });
    await flushUntil(() => mounted!.current().window.has(24000));
    const callsAfterJump = runBaseWindowMock.mock.calls.length;

    await act(async () => {
      mounted!.current().ensureRange(24000, 24010);
      await Promise.resolve();
    });

    expect(runBaseWindowMock.mock.calls.length).toBe(callsAfterJump);
  });

  it("loads every missing page covering a wide range, not just the first", async () => {
    mounted = await mountHook();
    const callsAfterLoad = runBaseWindowMock.mock.calls.length;

    let ensured: Awaited<ReturnType<HookResult["ensureRange"]>> | null = null;
    await act(async () => {
      ensured = await mounted!.current().ensureRange(0, 250);
    });

    expect(ensured!.complete).toBe(true);
    expect(mounted.current().window.has(120)).toBe(true);
    expect(mounted.current().window.has(240)).toBe(true);
    expect(mounted.current().window.has(250)).toBe(true);
    const offsets = runBaseWindowMock.mock.calls
      .slice(callsAfterLoad)
      .map((call) => call[0].offset)
      .sort((a, b) => a - b);
    expect(offsets).toEqual([BASE_WINDOW_SIZE, BASE_WINDOW_SIZE * 2]);
  });

  it("retries a failed page on the next range request instead of latching the failure", async () => {
    mounted = await mountHook();
    let failFirstFetchOfPage = true;
    runBaseWindowMock.mockImplementation(async (args) => {
      if (args.offset === BASE_WINDOW_SIZE && failFirstFetchOfPage) {
        failFirstFetchOfPage = false;
        throw new Error("page fetch failed");
      }
      return makePage(args.offset, Math.min(args.count, TOTAL - args.offset));
    });

    let first: Awaited<ReturnType<HookResult["ensureRange"]>> | null = null;
    await act(async () => {
      first = await mounted!
        .current()
        .ensureRange(BASE_WINDOW_SIZE, BASE_WINDOW_SIZE + 10);
    });
    expect(first!.complete).toBe(false);
    expect(first!.missingRanges).toEqual([
      [BASE_WINDOW_SIZE, BASE_WINDOW_SIZE + 10],
    ]);
    expect(mounted.current().window.has(BASE_WINDOW_SIZE)).toBe(false);

    let second: Awaited<ReturnType<HookResult["ensureRange"]>> | null = null;
    await act(async () => {
      second = await mounted!
        .current()
        .ensureRange(BASE_WINDOW_SIZE, BASE_WINDOW_SIZE + 10);
    });
    expect(second!.complete).toBe(true);
    expect(mounted.current().window.has(BASE_WINDOW_SIZE)).toBe(true);
    const pageFetches = runBaseWindowMock.mock.calls.filter(
      (call) => call[0].offset === BASE_WINDOW_SIZE,
    );
    expect(pageFetches.length).toBe(2);
  });

  it("keeps the current rows on screen during a refresh and swaps atomically on response", async () => {
    mounted = await mountHook();

    let resolvePage: (page: BaseResult) => void = () => {};
    const pending = new Promise<BaseResult>((resolve) => {
      resolvePage = resolve;
    });
    runBaseWindowMock.mockImplementationOnce(() => pending);

    let refreshPromise: Promise<void> | null = null;
    await act(async () => {
      refreshPromise = mounted!.current().refresh();
    });
    // The fetch is in flight; the previous window stays mounted.
    expect(mounted.current().sparseRows[0]?.path).toBe("notes/row-0.md");
    expect(mounted.current().result?.rows[0]?.path).toBe("notes/row-0.md");
    expect(mounted.current().window.loadedCount).toBe(BASE_WINDOW_SIZE);

    const reordered = makePage(0, BASE_WINDOW_SIZE);
    reordered.rows = [...reordered.rows].reverse();
    await act(async () => {
      resolvePage(reordered);
      await refreshPromise;
    });
    expect(mounted.current().sparseRows[0]?.path).toBe(
      `notes/row-${BASE_WINDOW_SIZE - 1}.md`,
    );
    expect(mounted.current().sparseRows[BASE_WINDOW_SIZE - 1]?.path).toBe(
      "notes/row-0.md",
    );
  });

  it("keeps the previous rows when a refresh fails", async () => {
    mounted = await mountHook();
    runBaseWindowMock.mockRejectedValueOnce(new Error("refresh failed"));

    await act(async () => {
      await mounted!.current().refresh();
    });

    expect(mounted.current().error).toContain("refresh failed");
    expect(mounted.current().result?.rows[0]?.path).toBe("notes/row-0.md");
    expect(mounted.current().window.has(0)).toBe(true);
  });
});
