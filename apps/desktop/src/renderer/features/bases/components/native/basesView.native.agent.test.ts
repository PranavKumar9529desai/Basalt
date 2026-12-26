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

vi.mock("../../lib/commands", async (importOriginal) => {
  const original = await importOriginal<typeof import("../../lib/commands")>();
  return {
    ...original,
    runBaseWindow: (args: RunBaseWindowArgs) => runBaseWindowMock(args),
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

function makeResult(viewType: "cards" | "table", view = "Cards"): BaseResult {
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
});
