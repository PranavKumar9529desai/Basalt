// @vitest-environment jsdom
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  DocumentAuthority,
  EventBus,
  ViewStateRegistry,
  type AppHub,
  type ViewMountContext,
  type VaultChangeBatchView,
  type WorkspaceLeafHandle,
} from "@workspace/app-api";
import { DisposableStore } from "@workspace/utils/pure";
import { createNativeDrawingView } from "./index";
import { decorateWikiLinks } from "./excalidrawMount";
import {
  createDrawingFeatureState,
  installDrawingFeatureState,
} from "./lib/drawingFeatureState";
import { getActiveDrawing } from "./lib/activeDrawing";
import { fingerprintDrawingPayload } from "./viewDocument";

interface FakeApi {
  appState: {
    scrollX: number;
    scrollY: number;
    zoom: { value: number };
  };
  getAppState: () => FakeApi["appState"];
  getSceneElements: () => readonly unknown[];
  updateScene: ReturnType<typeof vi.fn>;
  scrollToContent: ReturnType<typeof vi.fn>;
  updateLibrary: ReturnType<typeof vi.fn>;
}

interface FakeMountOptions {
  initialData: {
    elements?: readonly Record<string, unknown>[];
    appState?: Record<string, unknown>;
    files?: Record<string, unknown>;
  } | null;
  sourcePath: string;
  theme: "light" | "dark";
  sceneEpoch?: number;
  onChange: (
    elements: readonly Record<string, unknown>[],
    appState: Record<string, unknown>,
    files?: Record<string, unknown>,
  ) => void;
  onApiReady?: (api: FakeApi) => void;
}

interface FakeMountRecord {
  options: FakeMountOptions;
  updates: Array<{
    initialData?: FakeMountOptions["initialData"];
    theme?: "light" | "dark";
    sceneEpoch?: number;
  }>;
  api: FakeApi;
  disposed: boolean;
}

const excalidrawState = vi.hoisted(() => ({
  records: [] as FakeMountRecord[],
}));

vi.mock("./excalidrawMount", async () => {
  const actualDecorator = await vi.importActual<
    typeof import("./lib/decorateWikiLinks")
  >("./lib/decorateWikiLinks");
  return {
    decorateWikiLinks: actualDecorator.decorateWikiLinks,
    mountExcalidraw: vi.fn((options: FakeMountOptions) => {
      const initialApp = options.initialData?.appState ?? {};
      const rawZoom = initialApp.zoom;
      const zoom =
        rawZoom &&
        typeof rawZoom === "object" &&
        "value" in rawZoom &&
        typeof (rawZoom as { value?: unknown }).value === "number"
          ? { value: (rawZoom as { value: number }).value }
          : { value: 1 };
      const api: FakeApi = {
        appState: {
          scrollX:
            typeof initialApp.scrollX === "number" ? initialApp.scrollX : 0,
          scrollY:
            typeof initialApp.scrollY === "number" ? initialApp.scrollY : 0,
          zoom,
        },
        getAppState() {
          return api.appState;
        },
        getSceneElements: () => [],
        updateScene: vi.fn(),
        scrollToContent: vi.fn(),
        updateLibrary: vi.fn(),
      };
      const record: FakeMountRecord = {
        options,
        updates: [],
        api,
        disposed: false,
      };
      excalidrawState.records.push(record);
      options.onApiReady?.(api);
      return {
        element: document.createElement("div"),
        update(next: FakeMountRecord["updates"][number]) {
          record.updates.push(next);
        },
        getApi: () => api,
        dispose() {
          record.disposed = true;
        },
      };
    }),
  };
});

const SAMPLE_PATH = "Excalidraw/diagram.excalidraw.md";

interface DiskState {
  dataJson: string;
  rawMarkdown: string;
  rev: string;
  parsedDataJson?: string;
  openCalls: string[];
  saveCalls: Array<{
    path: string;
    data_json: string;
    raw_markdown: string | null;
    expected_rev?: string | null;
    force?: boolean | null;
  }>;
  serializeCalls: Array<{
    data_json: string;
    existing_markdown: string;
  }>;
  parseCalls: Array<{ content: string }>;
}

function sceneJson(
  elements: Array<Record<string, unknown>> = [
    {
      id: "e1",
      type: "rectangle",
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      version: 1,
      versionNonce: 1,
      isDeleted: false,
    },
  ],
): string {
  return JSON.stringify({
    type: "excalidraw",
    version: 2,
    source: "basalt",
    elements,
    appState: { viewBackgroundColor: "transparent", gridSize: 20 },
    files: {},
  });
}

function makeDisk(overrides: Partial<DiskState> = {}): DiskState {
  return {
    dataJson: sceneJson(),
    rawMarkdown: "# hybrid",
    rev: "r1",
    openCalls: [],
    saveCalls: [],
    serializeCalls: [],
    parseCalls: [],
    ...overrides,
  };
}

function batchView(path: string): VaultChangeBatchView {
  return {
    generation: 1,
    revision: 1,
    origin: "external",
    truncated: false,
    needsTreeRefresh: false,
    needsLinkRefresh: false,
    paths: new Set([path]),
    changes: [
      {
        path,
        oldPath: null,
        kind: "modified",
        mtime: null,
        tagsChanged: false,
        linksChanged: false,
        structural: false,
      },
    ],
  };
}

function makeApp(disk: DiskState) {
  const authority = new DocumentAuthority();
  const viewStates = new ViewStateRegistry();
  const events = new EventBus();
  const binaryBody = {
    read_drawing_with_rev: vi.fn(async ({ path }: { path: string }) => {
      disk.openCalls.push(path);
      return {
        ok: true as const,
        value: {
          metadata: { rev: disk.rev },
          body: new TextEncoder().encode(
            JSON.stringify({
              data_json: disk.dataJson,
              raw_markdown: disk.rawMarkdown,
              text_elements: [],
              created: null,
              updated: null,
            }),
          ),
        },
      };
    }),
  };
  const bytes = {
    save_drawing: vi.fn(
      async (
        args: {
          path: string;
          raw_markdown: string | null;
          expected_rev?: string | null;
          force?: boolean | null;
        },
        payload: Uint8Array,
      ) => {
        const dataJson =
          payload.byteLength > 0 ? new TextDecoder().decode(payload) : "";
        disk.saveCalls.push({
          path: args.path,
          data_json: dataJson,
          raw_markdown: args.raw_markdown,
          expected_rev: args.expected_rev,
          force: args.force,
        });
        if (dataJson) {
          disk.dataJson = dataJson;
        }
        disk.rev = `r${disk.saveCalls.length + 1}`;
        return { ok: true as const, value: disk.rev };
      },
    ),
  };
  const queries = {
    serialize_drawing: vi.fn(
      async (args: { data_json: string; existing_markdown: string }) => {
        disk.serializeCalls.push(args);
        return { ok: true as const, value: "# serialized\n" };
      },
    ),
    parse_drawing: vi.fn(async (args: { content: string }) => {
      disk.parseCalls.push(args);
      return {
        ok: true as const,
        value: { data_json: disk.parsedDataJson ?? disk.dataJson },
      };
    }),
  };
  const app = {
    events,
    documentAuthority: authority,
    viewStates,
    endpoints: { queries, binaryBody, bytes },
  } as unknown as AppHub;
  return { app, authority, viewStates, events, queries };
}

function makeLeaf(
  path: string,
  state: Record<string, unknown> = {},
): WorkspaceLeafHandle {
  return {
    id: "leaf-drawing-1",
    viewType: "drawing",
    state: { path, docEpoch: 1, ...state },
    contentEl: document.createElement("div"),
    pinned: false,
    navigationVersion: 1,
    getViewState: () => undefined,
    setViewState: () => {},
    getTitle: () => path,
    setTitle: () => {},
    focus: () => {},
    dispose: () => {},
    canGoBack: () => false,
    canGoForward: () => false,
    goBack: () => false,
    goForward: () => false,
    goToHistory: () => false,
    getHistorySnapshot: () => ({ entries: [], index: -1 }),
  };
}

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 24; i += 1) await Promise.resolve();
}

async function flushAsync(): Promise<void> {
  await flushMicrotasks();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await flushMicrotasks();
}

function setupDrawingState(): void {
  installDrawingFeatureState(createDrawingFeatureState());
}

describe("createNativeDrawingView", () => {
  let cleanups: Array<() => void> = [];

  beforeAll(() => {
    if (typeof Element.prototype.getAnimations !== "function") {
      Element.prototype.getAnimations = () => [];
    }
    if (typeof Element.prototype.scrollIntoView !== "function") {
      Element.prototype.scrollIntoView = () => {};
    }
  });

  beforeEach(() => {
    setupDrawingState();
    excalidrawState.records.length = 0;
    document.documentElement.dataset.themeMode = "dark";
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () =>
        ({
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          right: 1000,
          bottom: 800,
          width: 1000,
          height: 800,
          toJSON: () => ({}),
        }) as DOMRect,
    );
  });

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
    vi.useRealTimers();
    vi.restoreAllMocks();
    installDrawingFeatureState(null);
    document.body.replaceChildren();
    delete document.documentElement.dataset.themeMode;
  });

  function mountView(options: {
    path?: string;
    state?: Record<string, unknown>;
    disk?: DiskState;
    useRegisterProvider?: boolean;
  } = {}) {
    const path = options.path ?? SAMPLE_PATH;
    const disk = options.disk ?? makeDisk();
    const { app, authority, viewStates, events, queries } = makeApp(disk);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const leaf = makeLeaf(path, options.state);
    const disposables = new DisposableStore();
    const view = createNativeDrawingView();
    const ctx: ViewMountContext = {
      app,
      leaf,
      disposables,
      ...(options.useRegisterProvider === false
        ? {}
        : {
            registerViewStateProvider: (provider) =>
              viewStates.register(leaf.id, provider),
          }),
    };
    view.mount(container, ctx);
    cleanups.push(() => {
      view.dispose();
      disposables.dispose();
    });
    return {
      view,
      container,
      leaf,
      ctx,
      app,
      authority,
      viewStates,
      events,
      queries,
      disk,
    };
  }

  it("mounts native DOM, restores viewport, registers view state, and latches the active drawing", async () => {
    const path = "Excalidraw/kubernetes.excalidraw.md";
    const mounted = mountView({
      path,
      state: {
        viewState: {
          type: "drawing",
          scrollX: -310,
          scrollY: 145,
          zoom: 1.14,
        },
      },
    });
    await flushAsync();

    expect(mounted.disk.openCalls).toEqual([path]);
    const root = mounted.container.querySelector("[data-drawing-view]");
    expect(root).not.toBeNull();
    expect(
      mounted.container.querySelector("[aria-label='Raw Markdown editor']"),
    ).not.toBeNull();
    expect(excalidrawState.records).toHaveLength(1);
    const record = excalidrawState.records[0]!;
    expect(record.options.sourcePath).toBe(path);
    expect(record.options.initialData?.appState).toMatchObject({
      viewBackgroundColor: "transparent",
      gridSize: 20,
      scrollX: -310,
      scrollY: 145,
      zoom: { value: 1.14 },
    });
    expect(mounted.viewStates.size).toBe(1);

    record.api.appState = {
      scrollX: -120,
      scrollY: 64,
      zoom: { value: 1.5 },
    };
    expect(mounted.viewStates.harvest(mounted.leaf.id)).toEqual({
      type: "drawing",
      scrollX: -120,
      scrollY: 64,
      zoom: 1.5,
    });
    expect(mounted.view.getViewState?.()).toEqual({
      type: "drawing",
      scrollX: -120,
      scrollY: 64,
      zoom: 1.5,
    });
    expect(getActiveDrawing()).toBe(record.api);

    mounted.view.onHide?.();
    expect(getActiveDrawing()).toBeNull();
    mounted.view.onShow?.();
    expect(getActiveDrawing()).toBe(record.api);

    mounted.view.dispose();
    expect(getActiveDrawing()).toBeNull();
    expect(record.disposed).toBe(true);
  });

  it("falls back to app.viewStates registration when ctx has no explicit provider", async () => {
    const mounted = mountView({ useRegisterProvider: false });
    await flushAsync();
    expect(mounted.viewStates.size).toBe(1);
    expect(mounted.viewStates.harvest(mounted.leaf.id)).toMatchObject({
      type: "drawing",
    });
  });

  it("syncs theme from data-theme-mode mutations and on show", async () => {
    const mounted = mountView();
    await flushAsync();
    expect(excalidrawState.records[0]?.options.theme).toBe("dark");

    document.documentElement.dataset.themeMode = "light";
    await flushAsync();
    expect(excalidrawState.records[0]?.updates.at(-1)).toMatchObject({
      theme: "light",
    });

    mounted.view.onHide?.();
    document.documentElement.dataset.themeMode = "dark";
    await flushAsync();
    mounted.view.onShow?.();
    expect(excalidrawState.records[0]?.updates.at(-1)).toMatchObject({
      theme: "dark",
    });
  });

  it("round-trips viewport state through ViewStateRegistry across rename, navigate, and dispose", async () => {
    const disk = makeDisk();
    const mounted = mountView({
      path: "Excalidraw/one.excalidraw.md",
      disk,
      state: { docEpoch: 1 },
    });
    await flushAsync();
    const firstRecord = excalidrawState.records[0]!;
    firstRecord.api.appState = {
      scrollX: -120,
      scrollY: 64,
      zoom: { value: 1.5 },
    };
    const harvested = mounted.viewStates.harvest(mounted.leaf.id);
    expect(harvested).toEqual({
      type: "drawing",
      scrollX: -120,
      scrollY: 64,
      zoom: 1.5,
    });

    mounted.view.updateState?.(
      { path: "Excalidraw/one-renamed.excalidraw.md", docEpoch: 1 },
      { isNavigation: false },
    );
    await flushAsync();
    expect(mounted.viewStates.pendingSize).toBe(0);
    const renamedRecord = excalidrawState.records.at(-1)!;
    expect(renamedRecord.api.appState).toMatchObject({
      scrollX: -120,
      scrollY: 64,
      zoom: { value: 1.5 },
    });
    expect(disk.openCalls).toContain("Excalidraw/one-renamed.excalidraw.md");

    mounted.view.updateState?.(
      { path: "Excalidraw/two.excalidraw.md", docEpoch: 2 },
      { isNavigation: true },
    );
    expect(
      mounted.viewStates.getPendingFileState(
        "Excalidraw/one.excalidraw.md",
      ),
    ).toBeUndefined();
    expect(
      mounted.viewStates.getPendingFileState(
        "Excalidraw/one-renamed.excalidraw.md",
      ),
    ).toEqual({
      type: "drawing",
      scrollX: -120,
      scrollY: 64,
      zoom: 1.5,
    });
    await flushAsync();
    expect(excalidrawState.records.at(-1)?.options.sourcePath).toBe(
      "Excalidraw/two.excalidraw.md",
    );

    const twoRecord = excalidrawState.records.at(-1)!;
    twoRecord.api.appState = {
      scrollX: 12,
      scrollY: -34,
      zoom: { value: 0.75 },
    };
    mounted.view.dispose();
    expect(mounted.viewStates.size).toBe(0);
    expect(mounted.viewStates.harvest(mounted.leaf.id)).toBeUndefined();
    expect(
      mounted.viewStates.getPendingFileState("Excalidraw/two.excalidraw.md"),
    ).toEqual({
      type: "drawing",
      scrollX: 12,
      scrollY: -34,
      zoom: 0.75,
    });

    cleanups = [];
    const restored = mountView({
      path: "Excalidraw/restored.excalidraw.md",
      disk: makeDisk(),
      state: {
        docEpoch: 1,
        viewState: {
          type: "drawing",
          scrollX: -310,
          scrollY: 145,
          zoom: 1.14,
        },
      },
    });
    await flushAsync();
    expect(
      excalidrawState.records.at(-1)?.options.initialData?.appState,
    ).toMatchObject({
      scrollX: -310,
      scrollY: 145,
      zoom: { value: 1.14 },
    });
    expect(restored.viewStates.size).toBe(1);
  });

  it("reloads a clean drawing on external edit and bumps the scene epoch", async () => {
    const disk = makeDisk();
    const mounted = mountView({ disk });
    await flushAsync();
    const record = excalidrawState.records[0]!;
    expect(record.options.initialData?.elements?.[0]?.id).toBe("e1");

    disk.dataJson = sceneJson([
      {
        id: "e2",
        type: "rectangle",
        x: 10,
        y: 20,
        width: 30,
        height: 40,
        version: 1,
        versionNonce: 2,
        isDeleted: false,
      },
    ]);
    mounted.events.emit(
      "vault:external-changed",
      batchView(mounted.leaf.state.path as string),
    );
    await flushAsync();

    const update = record.updates.at(-1);
    expect(update?.sceneEpoch).toBe(1);
    expect(update?.initialData?.elements?.[0]?.id).toBe("e2");
    expect(
      mounted.container.querySelector("[data-drawing-conflict-banner]"),
    ).toBeNull();
    expect(disk.saveCalls).toHaveLength(0);
  });

  it("surfaces dirty conflicts, blocks autosave, and resolves Keep mine / Reload from disk", async () => {
    vi.useFakeTimers();
    const disk = makeDisk();
    const mounted = mountView({ disk });
    await flushMicrotasks();
    const record = excalidrawState.records[0]!;
    record.options.onChange(
      [
        {
          id: "e1",
          type: "rectangle",
          x: 0,
          y: 0,
          width: 100,
          height: 80,
          version: 2,
          versionNonce: 1,
          isDeleted: false,
        },
      ],
      { scrollX: 0, scrollY: 0, zoom: { value: 1 }, gridSize: 20 },
      {},
    );

    disk.dataJson = sceneJson([
      {
        id: "e2",
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        version: 1,
        versionNonce: 9,
        isDeleted: false,
      },
    ]);
    mounted.events.emit(
      "vault:external-changed",
      batchView(mounted.leaf.state.path as string),
    );
    await flushMicrotasks();

    const banner = mounted.container.querySelector(
      "[data-drawing-conflict-banner]",
    );
    expect(banner).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    await flushMicrotasks();
    expect(disk.saveCalls).toHaveLength(0);

    const keepButton = [...banner!.querySelectorAll("button")].find(
      (button) => button.textContent === "Keep mine",
    );
    expect(keepButton).toBeDefined();
    keepButton!.click();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();
    expect(disk.saveCalls).toHaveLength(1);
    expect(
      JSON.parse(disk.saveCalls[0]!.data_json).elements[0].version,
    ).toBe(2);
    expect(
      mounted.container.querySelector("[data-drawing-conflict-banner]"),
    ).toBeNull();
  });

  it("resolves a conflict by reloading from disk with a fresh scene epoch", async () => {
    vi.useFakeTimers();
    const disk = makeDisk();
    const mounted = mountView({ disk });
    await flushMicrotasks();
    const record = excalidrawState.records[0]!;
    record.options.onChange(
      [
        {
          id: "e1",
          type: "rectangle",
          x: 0,
          y: 0,
          width: 100,
          height: 80,
          version: 2,
          versionNonce: 1,
          isDeleted: false,
        },
      ],
      { scrollX: 0, scrollY: 0, zoom: { value: 1 }, gridSize: 20 },
      {},
    );
    disk.dataJson = sceneJson([
      {
        id: "e2",
        type: "rectangle",
        x: 0,
        y: 0,
        width: 100,
        height: 80,
        version: 1,
        versionNonce: 9,
        isDeleted: false,
      },
    ]);
    mounted.events.emit(
      "vault:external-changed",
      batchView(mounted.leaf.state.path as string),
    );
    await flushMicrotasks();
    const banner = mounted.container.querySelector(
      "[data-drawing-conflict-banner]",
    );
    expect(banner).not.toBeNull();

    const reloadButton = [...banner!.querySelectorAll("button")].find(
      (button) => button.textContent === "Reload from disk",
    );
    expect(reloadButton).toBeDefined();
    reloadButton!.click();
    await flushMicrotasks();
    await vi.advanceTimersByTimeAsync(0);
    await flushMicrotasks();

    const update = record.updates.at(-1);
    expect(update?.sceneEpoch).toBe(1);
    expect(update?.initialData?.elements?.[0]?.id).toBe("e2");
    expect(
      mounted.container.querySelector("[data-drawing-conflict-banner]"),
    ).toBeNull();
    expect(disk.saveCalls).toHaveLength(0);
  });

  it("toggles Raw Markdown mode while keeping Excalidraw mounted and parses back to a fresh scene", async () => {
    const disk = makeDisk();
    const mounted = mountView({ disk });
    await flushAsync();
    const record = excalidrawState.records[0]!;
    const surface = () =>
      mounted.container.querySelector<HTMLElement>("[data-drawing-surface]")!;
    const raw = () =>
      mounted.container.querySelector<HTMLElement>("[data-drawing-raw]")!;
    const textarea = () =>
      mounted.container.querySelector<HTMLTextAreaElement>(
        "textarea[aria-label='Raw Markdown editor']",
      )!;
    expect(surface().hidden).toBe(false);
    expect(raw().hidden).toBe(true);

    const trigger = mounted.container.querySelector<HTMLElement>(
      "[aria-label='Drawing settings']",
    )!;
    expect(trigger).not.toBeNull();
    trigger.click();
    await flushAsync();
    const rawItem = [...document.querySelectorAll<HTMLElement>("[role='menuitem']")]
      .find((item) => item.textContent === "Raw Markdown");
    expect(rawItem).toBeDefined();
    rawItem!.click();
    await flushAsync();

    expect(disk.serializeCalls).toHaveLength(1);
    expect(surface().hidden).toBe(true);
    expect(raw().hidden).toBe(false);
    expect(textarea().value).toBe("# serialized\n");
    expect(record.disposed).toBe(false);

    disk.parsedDataJson = sceneJson([
      {
        id: "e2",
        type: "rectangle",
        x: 5,
        y: 6,
        width: 20,
        height: 30,
        version: 1,
        versionNonce: 3,
        isDeleted: false,
      },
    ]);
    trigger.click();
    await flushAsync();
    const canvasItem = [
      ...document.querySelectorAll<HTMLElement>("[role='menuitem']"),
    ].find((item) => item.textContent === "Canvas");
    expect(canvasItem).toBeDefined();
    canvasItem!.click();
    await flushAsync();

    expect(disk.parseCalls).toHaveLength(1);
    expect(disk.parseCalls[0]!.content).toBe("# serialized\n");
    expect(surface().hidden).toBe(false);
    expect(raw().hidden).toBe(true);
    const update = record.updates.at(-1);
    expect(update?.sceneEpoch).toBe(1);
    expect(update?.initialData?.elements?.[0]?.id).toBe("e2");
  });
});

describe("drawing pure helpers", () => {
  it("decorates transclusion and wiki-link text elements", () => {
    const elements = decorateWikiLinks([
      {
        id: "t1",
        type: "text",
        x: 10,
        y: 20,
        width: 200,
        height: 40,
        text: "![[Roadmap#Milestones]]",
      },
      {
        id: "t2",
        type: "text",
        x: 10,
        y: 80,
        width: 200,
        height: 40,
        text: "[[PlainNote]]",
      },
    ]);

    expect(elements[0]!.link).toBe("![[Roadmap#Milestones]]");
    expect(elements[0]!.customData).toEqual({
      transclusion: { notePath: "Roadmap", subpath: "Milestones" },
    });
    expect(elements[1]!.link).toBe("basalt://note/PlainNote");
  });

  it("fingerprintDrawingPayload ignores deleted stubs and view-state fields", () => {
    const a = fingerprintDrawingPayload({
      dataJson: JSON.stringify({
        elements: [
          { id: "e1", version: 1, isDeleted: false },
          { id: "gone", version: 3, isDeleted: true },
        ],
        appState: { gridSize: 20, viewBackgroundColor: "red", scrollX: 10 },
        files: {},
      }),
      rawMarkdown: null,
    });
    const b = fingerprintDrawingPayload({
      dataJson: JSON.stringify({
        elements: [{ id: "e1", version: 1, isDeleted: false }],
        appState: { gridSize: 20, scrollX: 999 },
        files: {},
      }),
      rawMarkdown: "ignored in canvas domain",
    });
    expect(a).toBe(b);
    expect(
      fingerprintDrawingPayload({ dataJson: "", rawMarkdown: "# notes" }),
    ).toBe("raw:# notes");
  });
});
