// @vitest-environment jsdom
/**
 * Native Bases view composition (T40 / #639): mounts the section shell,
 * toolbar, active layout body, summary footer, keyboard view switching,
 * native `BasaltView` lifecycle, and disposes cleanly — without React.
 */
import { createAgent } from "@workspace/ui/components/ui/agent";
import type { ViewServices } from "@workspace/app-api";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { ViewMountContext } from "@workspace/app-api";
import type { RunBaseWindowArgs } from "../../lib/commands";
import type { BaseResult, BaseRow } from "../../types";
import { configureBasesHost } from "../../lib/basesHost";
import {
  createBasesFeatureState,
  installBasesFeatureState,
} from "../../lib/basesFeatureState";
import { createBasesView, mountBasesView } from "./basesView";

function installBasesHost(services: ViewServices) {
  configureBasesHost({
    endpoints: () => services.endpoints as never,
    services,
  });
}

const runBaseWindowMock =
  vi.fn<(args: RunBaseWindowArgs) => Promise<BaseResult>>();
const patchAndQueryMock = vi.fn<(args: unknown) => Promise<[unknown, unknown]>>();
const mutateMock = vi.fn<(args: unknown) => Promise<unknown>>();

vi.mock("../../lib/commands", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../lib/commands")>();
  return {
    ...original,
    runBaseWindow: (args: RunBaseWindowArgs) => runBaseWindowMock(args),
    patchBaseAndQuery: (args: unknown) => patchAndQueryMock(args),
    mutateBaseProperties: (args: unknown) => mutateMock(args),
  };
});

const ROWS: BaseRow[] = [
  {
    path: "notes/alpha.md",
    cells: {
      "file.name": { type: "text", value: "alpha" },
      status: { type: "text", value: "todo" },
    },
    group: null,
  },
  {
    path: "notes/beta.md",
    cells: {
      "file.name": { type: "text", value: "beta" },
      status: { type: "text", value: "done" },
    },
    group: null,
  },
];

function makeResult(viewType: "cards" | "table" | "list" | "kanban", view = "Cards"): BaseResult {
  return {
    view,
    view_type: viewType,
    view_data: {},
    source: "files",
    identity_property: "file.name",
    base_backlinks: 0,
    available: 2,
    page: 0,
    page_size: 120,
    has_more: false,
    views: ["Cards", "Table"],
    columns: [
      { id: "file.name", name: "Name", kind: "text", editable: false },
      { id: "status", name: "Status", kind: "text", editable: true },
    ],
    properties: [
      {
        id: "file.name",
        label: "Name",
        kind: "text",
        group: "file",
        icon: "file-text",
        editable: false,
        identity: true,
        origin: "builtin",
      },
      {
        id: "status",
        label: "Status",
        kind: "text",
        group: "frontmatter",
        icon: "tag",
        editable: true,
        identity: false,
        origin: "frontmatter",
      },
    ],
    rows: ROWS,
    total: 2,
    shown: 2,
    truncated: false,
    errors: [],
    groups: [],
    summaries: { status: { type: "text", value: "1 done" } },
    view_state: {
      filters: null,
      sort: [],
      group_by: null,
      order: ["file.name", "status"],
      limit: 100,
    },
    global_filters: null,
  };
}

async function flushUntil(condition: () => boolean): Promise<void> {
  for (let i = 0; i < 100 && !condition(); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

describe("native Bases view composition", () => {
  const openNote = vi.fn();

  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
  });

  beforeEach(() => {
    installBasesFeatureState(createBasesFeatureState());
  });

  afterEach(() => {
    document.body.innerHTML = "";
    configureBasesHost(null);
    installBasesFeatureState(null);
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("mounts cards, exposes agent toolbar controls, renders the summary footer, and switches views by keyboard", async () => {
    openNote.mockReset();
    runBaseWindowMock.mockReset();
    runBaseWindowMock.mockImplementation(async (args) =>
      makeResult("cards", args.view ?? "Cards"),
    );
    installBasesHost({
      openNote,
      resolveAsset: (target: string) => `asset://localhost/vault/${target}`,
      endpoints: {
        queries: {
          open_base_with_rev: async () => ({ ok: true, value: { rev: "r1" } }),
        },
      },
    } as unknown as ViewServices);

    const agent = createAgent({ allow: () => true });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountBasesView(container, {
      tab: { id: "tab-base", path: "notes/tasks.base" },
    });

    await flushUntil(() => container.querySelector("[data-note-card]") !== null);
    const section = container.querySelector('section[aria-label="Base contents"]');
    expect(section).not.toBeNull();
    expect(container.querySelector('[data-note-card="notes/alpha.md"]')).not.toBeNull();
    expect(container.textContent).toContain("1 done");

    const snapshot = agent.snapshot();
    expect(
      snapshot.some(
        (entry) =>
          entry.component === "toggle" && entry.label === "Search this view",
      ),
    ).toBe(true);
    expect(
      snapshot.some(
        (entry) => entry.component === "button" && entry.label === "New",
      ),
    ).toBe(true);

    window.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "PageDown",
        ctrlKey: true,
        shiftKey: true,
        bubbles: true,
      }),
    );
    await flushUntil(() => runBaseWindowMock.mock.calls.length >= 2);
    expect(runBaseWindowMock.mock.calls.at(-1)?.[0].view).toBe("Table");
    expect(handle.getViewState()).toEqual({ type: "base", view: "Table", page: 0 });

    const title = container.querySelector('[data-note-card="notes/alpha.md"]')!
      .querySelector("button")!;
    title.dispatchEvent(new MouseEvent("click", { ctrlKey: true, bubbles: true }));
    expect(openNote).toHaveBeenLastCalledWith("notes/alpha.md", { mode: "tab" });

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("renders a table layout with summary cells and disposes cleanly", async () => {
    openNote.mockReset();
    runBaseWindowMock.mockReset();
    runBaseWindowMock.mockResolvedValue(makeResult("table", "Table"));
    installBasesHost({
      openNote,
      endpoints: {
        queries: {
          open_base_with_rev: async () => ({ ok: true, value: { rev: "r1" } }),
        },
      },
    } as unknown as ViewServices);

    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountBasesView(container, {
      tab: { id: "tab-table", path: "notes/tasks.base" },
    });

    await flushUntil(() => container.querySelector('[role="grid"]') !== null);
    expect(container.querySelector('[role="grid"]')).not.toBeNull();
    expect(container.textContent).toContain("1 done");
    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("implements the native BasaltView lifecycle and updates state", async () => {
    openNote.mockReset();
    runBaseWindowMock.mockReset();
    runBaseWindowMock.mockImplementation(async (args) =>
      makeResult("cards", args.view ?? "Cards"),
    );
    installBasesHost({
      openNote,
      resolveAsset: (target: string) => `asset://localhost/vault/${target}`,
      endpoints: {
        queries: {
          open_base_with_rev: async () => ({ ok: true, value: { rev: "r1" } }),
        },
      },
    } as unknown as ViewServices);

    const container = document.createElement("div");
    document.body.appendChild(container);
    const view = createBasesView();
    const viewState = { type: "base", view: "Cards", page: 0 };
    const leafState: Record<string, unknown> = {
      path: "notes/tasks.base",
      docEpoch: 1,
      viewState,
    };
    const leaf = {
      id: "leaf-base",
      viewType: "base",
      state: leafState,
      getViewState: () => viewState,
    };
    const ctx = {
      app: {},
      leaf,
      disposables: { add: () => () => {} },
    } as unknown as ViewMountContext;

    view.mount(container, ctx);
    await flushUntil(() => container.querySelector("[data-note-card]") !== null);
    expect(container.querySelector("[data-note-card]")).not.toBeNull();

    view.updateState?.({ path: "notes/other.base", docEpoch: 2, viewState });
    await flushUntil(
      () =>
        runBaseWindowMock.mock.calls.some(
          (call) => call[0].path === "notes/other.base",
        ),
    );
    expect(
      runBaseWindowMock.mock.calls.some(
        (call) => call[0].path === "notes/other.base",
      ),
    ).toBe(true);

    expect(view.getViewState?.()).toEqual({ type: "base", view: "Cards", page: 0 });
    view.dispose();
    expect(container.children).toHaveLength(0);
  });

  it("renders grouped list rows, aligned headers, column drag/resize and row drop-to-group", async () => {
    openNote.mockReset();
    runBaseWindowMock.mockReset();
    patchAndQueryMock.mockReset();
    mutateMock.mockReset();
    patchAndQueryMock.mockResolvedValue([{ rev: "r2" }, null]);
    mutateMock.mockResolvedValue({
      applied: 1,
      undoEntries: [],
      bodyTagsReadOnly: [],
      skipped: [],
    });
    const base = makeResult("list", "Default view");
    const grouped: BaseResult = {
      ...base,
      columns: [
        { id: "file.name", name: "File name", kind: "text", editable: false },
        { id: "file.mtime", name: "Modified time", kind: "date", editable: false },
        { id: "file.ctime", name: "Created time", kind: "date", editable: false },
        { id: "status", name: "Status", kind: "text", editable: true },
      ],
      rows: [
        {
          path: "notes/alpha.md",
          group: "string:todo",
          cells: {
            "file.name": { type: "text", value: "alpha" },
            status: { type: "text", value: "todo" },
          },
        },
        {
          path: "notes/beta.md",
          group: "string:done",
          cells: {
            "file.name": { type: "text", value: "beta" },
            status: { type: "text", value: "done" },
          },
        },
      ],
      groups: [
        { id: "string:todo", label: "todo", count: 1, key: { type: "text", value: "todo" } },
        { id: "string:done", label: "done", count: 1, key: { type: "text", value: "done" } },
      ],
      view_state: {
        ...base.view_state,
        sort: [],
        group_by: { property: "status", direction: "asc" as const } as never,
        order: ["file.name", "status"],
        limit: 100,
      },
    };
    runBaseWindowMock.mockResolvedValue(grouped);
    installBasesHost({
      openNote,
      endpoints: {
        queries: {
          open_base_with_rev: async () => ({ ok: true, value: { rev: "r1" } }),
        },
      },
    } as unknown as ViewServices);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountBasesView(container, {
      tab: { id: "tab-list", path: "notes/tasks.base" },
    });
    await flushUntil(() => container.querySelector('[data-base-group="string:todo"]') !== null);
    expect(container.querySelector('[data-base-group="string:todo"]')?.textContent).toContain("todo");

    const dateHeader = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Sort by Date modified"]',
    );
    expect(dateHeader).not.toBeNull();
    expect(dateHeader!.className).toContain("inline-flex");
    expect(dateHeader!.className).toContain("items-center");
    expect(dateHeader!.className).toContain("justify-start");

    const headerWraps = Array.from(
      container.querySelectorAll<HTMLElement>("[data-reflow-key]"),
    ).filter((el) => el.dataset.reflowKey !== "file.name" || !el.dataset.listCell);
    const headerWrap = (id: string) =>
      headerWraps.find((el) => el.dataset.reflowKey === id)!;
    const rects: Record<string, [number, number]> = {
      "file.name": [0, 200],
      "file.mtime": [200, 132],
      "file.ctime": [332, 132],
      status: [464, 160],
    };
    for (const [id, [left, width]] of Object.entries(rects)) {
      headerWrap(id).getBoundingClientRect = () =>
        ({ width, height: 32, left, top: 0, right: left + width, bottom: 32, x: left, y: 0, toJSON: () => ({}) }) as DOMRect;
    }
    const statusSort = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Sort by Status"]',
    )!;
    statusSort.dispatchEvent(
      new MouseEvent("pointerdown", { button: 0, clientX: 500, clientY: 10, bubbles: true }),
    );
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 50, clientY: 10 }));
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 50, clientY: 10 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await flushUntil(() =>
      patchAndQueryMock.mock.calls.some((call) => {
        const patch = (call[0] as { patch?: { order?: string[] } }).patch;
        return Array.isArray(patch?.order) && patch!.order![0] === "status";
      }),
    );
    expect(
      patchAndQueryMock.mock.calls.some((call) => {
        const patch = (call[0] as { patch?: { order?: string[] } }).patch;
        return patch?.order?.[0] === "status";
      }),
    ).toBe(true);

    const statusWrap = headerWrap("status");
    statusWrap.getBoundingClientRect = () =>
      ({ width: 160, height: 32, left: 0, top: 0, right: 160, bottom: 32, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    const sash = container.querySelector<HTMLElement>(
      '[role="separator"][aria-label="Resize Status"]',
    );
    expect(sash).not.toBeNull();
    sash!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    await flushUntil(() =>
      patchAndQueryMock.mock.calls.some((call) => {
        const patch = (call[0] as { patch?: { view_data?: { columnSize?: Record<string, number> } } }).patch;
        return typeof patch?.view_data?.columnSize?.status === "number";
      }),
    );
    expect(
      patchAndQueryMock.mock.calls.some((call) => {
        const patch = (call[0] as { patch?: { view_data?: { columnSize?: Record<string, number> } } }).patch;
        return typeof patch?.view_data?.columnSize?.status === "number";
      }),
    ).toBe(true);

    const rowEl = container.querySelector<HTMLElement>('[data-row-path="notes/alpha.md"]')!;
    const doneHeader = container.querySelector<HTMLElement>('[data-base-group="string:done"]')!;
    doneHeader.getBoundingClientRect = () =>
      ({ width: 300, height: 30, left: 0, top: 0, right: 300, bottom: 30, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    rowEl.dispatchEvent(
      new MouseEvent("pointerdown", { button: 0, clientX: 10, clientY: 10, bubbles: true }),
    );
    window.dispatchEvent(new MouseEvent("pointermove", { clientX: 40, clientY: 15 }));
    window.dispatchEvent(new MouseEvent("pointerup", { clientX: 40, clientY: 15 }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await flushUntil(() => mutateMock.mock.calls.length > 0);
    expect(JSON.stringify(mutateMock.mock.calls[0]?.[0])).toContain("status");
    expect(JSON.stringify(mutateMock.mock.calls[0]?.[0])).toContain("done");

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });

  it("cancels pending filter debounce on structural edits and commits the latest group", async () => {
    openNote.mockReset();
    runBaseWindowMock.mockReset();
    patchAndQueryMock.mockReset();
    mutateMock.mockReset();
    runBaseWindowMock.mockResolvedValue(makeResult("list", "Default view"));
    patchAndQueryMock.mockResolvedValue([{ rev: "r2" }, null]);
    installBasesHost({
      openNote,
      endpoints: {
        queries: {
          open_base_with_rev: async () => ({ ok: true, value: { rev: "r1" } }),
        },
      },
    } as unknown as ViewServices);
    const agent = createAgent({ allow: () => true });
    const container = document.createElement("div");
    document.body.appendChild(container);
    const handle = mountBasesView(container, {
      tab: { id: "tab-filter", path: "notes/tasks.base" },
    });
    await flushUntil(() => container.querySelector('[data-row-path="notes/alpha.md"]') !== null);

    const filterTrigger = agent
      .snapshot()
      .find((entry) => entry.component === "popover" && (entry.label ?? "").includes("Filter"));
    expect(filterTrigger).toBeDefined();
    await agent.act({
      steps: [{ ref: filterTrigger!.ref, action: "setOpen", args: [true] }],
    });
    await Promise.resolve();
    expect(document.body.textContent).toContain("This view (0)");
    expect(document.body.textContent).not.toContain("No filters in this scope.");

    vi.useFakeTimers();
    const findAddFilter = () =>
      [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
        (button) =>
          button.textContent?.includes("Add filter") &&
          !button.textContent?.includes("group"),
      )!;
    findAddFilter().click();
    const valueInput = () =>
      document.body.querySelector<HTMLInputElement>(
        'input[aria-label="Filter value"]',
      )!;
    expect(document.activeElement).toBe(valueInput());
    valueInput().value = "done";
    valueInput().dispatchEvent(new Event("input", { bubbles: true }));
    expect(document.activeElement).toBe(valueInput());

    findAddFilter().click();
    const inputs = document.body.querySelectorAll<HTMLInputElement>(
      'input[aria-label="Filter value"]',
    );
    expect(inputs).toHaveLength(2);
    expect(inputs[0]!.value).toBe("done");
    expect(document.activeElement).toBe(inputs[1]);

    vi.advanceTimersByTime(250);
    vi.useRealTimers();
    await flushUntil(
      () =>
        patchAndQueryMock.mock.calls.filter(
          (call) =>
            (call[0] as { patch?: { filters?: unknown } }).patch?.filters !==
            undefined,
        ).length >= 2,
    );

    const filterPatches = patchAndQueryMock.mock.calls
      .map((call) => (call[0] as { patch?: { filters?: unknown } }).patch)
      .filter((patch) => patch?.filters !== undefined);
    expect(filterPatches.length).toBe(2);
    const last = JSON.stringify(filterPatches.at(-1));
    expect(last).toContain("done");
    expect(last).toContain("file.name");

    handle.destroy();
    expect(container.children).toHaveLength(0);
  });
});
