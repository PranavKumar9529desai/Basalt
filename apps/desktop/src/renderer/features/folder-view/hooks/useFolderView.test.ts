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

vi.mock("../lib/commands", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/commands")>();
  return {
    ...original,
    runFolderViewWindow: (input: RunFolderWindowInput) => runFolderViewWindowMock(input),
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

  it("anchors a jump to offset 24000 and preserves the first page", async () => {
    mounted = await mountHook();
    const callsAfterLoad = runFolderViewWindowMock.mock.calls.length;

    await act(async () => {
      mounted!.current().ensureRange(24000, 24010);
    });
    await flushUntil(() => mounted!.current().window.has(24000));

    const sparseItems = mounted.current().sparseItems;
    expect(sparseItems[0]?.path).toBe("notes/entry-0.md");
    expect(sparseItems[119]?.path).toBe("notes/entry-119.md");
    expect(120 in sparseItems).toBe(false);
    expect(sparseItems[120]).toBeUndefined();
    expect(sparseItems[24000]?.path).toBe("notes/entry-24000.md");
    expect(sparseItems[24001]?.path).toBe("notes/entry-24001.md");
    expect(sparseItems.length).toBe(24000 + FOLDER_WINDOW_SIZE);
    expect(mounted.current().window.get(24000)?.path).toBe("notes/entry-24000.md");
    // Dense items remains hole-free for dense-array consumers.
    const denseItems = mounted.current().items;
    expect(denseItems.every((e) => e !== undefined)).toBe(true);
    expect(denseItems.length).toBe(FOLDER_WINDOW_SIZE * 2);
    expect(runFolderViewWindowMock.mock.calls.length).toBe(callsAfterLoad + 1);
    expect(runFolderViewWindowMock.mock.calls.at(-1)?.[0].offset).toBe(24000);
  });

  it("skips a fetch when the requested range is loaded", async () => {
    mounted = await mountHook();
    await act(async () => {
      mounted!.current().ensureRange(24000, 24010);
    });
    await flushUntil(() => mounted!.current().window.has(24000));
    const callsAfterJump = runFolderViewWindowMock.mock.calls.length;

    await act(async () => {
      mounted!.current().ensureRange(24000, 24010);
      await Promise.resolve();
    });

    expect(runFolderViewWindowMock.mock.calls.length).toBe(callsAfterJump);
  });
});
