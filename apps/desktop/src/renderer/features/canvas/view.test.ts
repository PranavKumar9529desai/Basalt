// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DocumentAuthority,
  EventBus,
  ViewStateRegistry,
  type AppHub,
  type WorkspaceLeafHandle,
} from "@workspace/app-api";
import { DisposableStore } from "@workspace/utils/pure";
import type { CanvasChromeHost } from "./chrome/chromeHost";
import { CanvasCamera } from "./engine/camera";
import { CanvasSceneStore } from "./engine/sceneStore";
import { createNativeCanvasView, getActiveCanvas } from "./index";
import {
  createCanvasFeatureState,
  installCanvasFeatureState,
} from "./lib/canvasFeatureState";
import type { CanvasDocument } from "./types";
import { computeCanvasSelectionState } from "./viewChrome";
import { createCanvasTransfer } from "./viewTransfer";

const SAMPLE_DOC: CanvasDocument = {
  nodes: [
    { id: "n1", type: "text", text: "One", x: 0, y: 0, width: 250, height: 60 },
    { id: "n2", type: "text", text: "Two", x: 500, y: 0, width: 250, height: 60 },
  ],
  edges: [
    {
      id: "e1",
      fromNode: "n1",
      toNode: "n2",
      fromSide: "right",
      toSide: "left",
    },
  ],
};

interface OpenedDocument {
  content: string;
  rev: string;
  saved: Array<{ path: string; content: string }>;
  openCalls: string[];
}

function makeOpened(doc: CanvasDocument = SAMPLE_DOC): OpenedDocument {
  return {
    content: JSON.stringify(doc),
    rev: "rev-1",
    saved: [],
    openCalls: [],
  };
}

function makeLeaf(
  path: string,
  state: Record<string, unknown> = {},
): WorkspaceLeafHandle {
  return {
    id: "leaf-canvas-1",
    viewType: "canvas",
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

function makeApp(opened: OpenedDocument): {
  app: AppHub;
  authority: DocumentAuthority;
  viewStates: ViewStateRegistry;
  events: EventBus;
} {
  const authority = new DocumentAuthority();
  const viewStates = new ViewStateRegistry();
  const events = new EventBus();
  const queries = {};
  const binaryBody = {
    open_canvas_with_rev: vi.fn(async ({ path }: { path: string }) => {
      opened.openCalls.push(path);
      return {
        ok: true,
        value: {
          metadata: { rev: opened.rev },
          body: new TextEncoder().encode(opened.content),
        },
      };
    }),
  };
  const bytes = {
    save_canvas: vi.fn(
      async (
        {
          path,
        }: {
          path: string;
          expected_rev?: string | null;
          force?: boolean | null;
        },
        payload: Uint8Array,
      ) => {
        opened.saved.push({ path, content: new TextDecoder().decode(payload) });
        opened.rev = `rev-${opened.saved.length + 1}`;
        return { ok: true, value: opened.rev };
      },
    ),
  };
  const app = {
    events,
    documentAuthority: authority,
    viewStates,
    endpoints: { queries, binaryBody, bytes },
  } as unknown as AppHub;
  return { app, authority, viewStates, events };
}

async function flushAsync(): Promise<void> {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function sampleRaf(): { flushOne: () => void } {
  let pending: FrameRequestCallback | null = null;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    pending = cb;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    pending = null;
  });
  return {
    flushOne() {
      const cb = pending;
      pending = null;
      cb?.(performance.now());
    },
  };
}

describe("createNativeCanvasView", () => {
  let cleanups: Array<() => void> = [];

  beforeEach(() => {
    installCanvasFeatureState(createCanvasFeatureState());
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
    sampleRaf();
  });

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    installCanvasFeatureState(null);
    document.body.replaceChildren();
  });

  function mountView(
    options: {
      path?: string;
      state?: Record<string, unknown>;
      opened?: OpenedDocument;
    } = {},
  ) {
    const path = options.path ?? "boards/plan.canvas";
    const opened = options.opened ?? makeOpened();
    const { app, authority, viewStates } = makeApp(opened);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const leaf = makeLeaf(path, options.state);
    const disposables = new DisposableStore();
    const view = createNativeCanvasView();
    const ctx = { app, leaf, disposables };
    view.mount(container, ctx);
    cleanups.push(() => {
      view.dispose();
      disposables.dispose();
    });
    return { view, container, leaf, ctx, app, authority, viewStates, opened };
  }

  it("mounts native DOM, loads the document, renders nodes, fits the initial view, and registers view state", async () => {
    const { view, container, viewStates, opened } = mountView();
    await flushAsync();

    const wrapper = container.querySelector<HTMLElement>(".canvas-wrapper");
    expect(wrapper).not.toBeNull();
    expect(wrapper!.querySelector("[data-canvas-background]")).not.toBeNull();
    expect(wrapper!.querySelector(".canvas")).not.toBeNull();
    expect(wrapper!.querySelectorAll(".canvas-node")).toHaveLength(2);
    expect(wrapper!.querySelectorAll("[data-edge-id]")).toHaveLength(1);
    expect(opened.openCalls).toEqual(["boards/plan.canvas"]);

    const handle = getActiveCanvas();
    expect(handle).not.toBeNull();
    expect(handle!.scene.nodes.size).toBe(2);
    expect(handle!.scene.edges.size).toBe(1);

    // Two 250px cards 500px apart -> bbox 0..750 x 0..60 centered in 1000x800.
    expect(handle!.camera.getState()).toMatchObject({
      type: "canvas",
      x: 375,
      y: 30,
      zoom: 0,
    });
    expect(viewStates.harvest("leaf-canvas-1")).toMatchObject({
      type: "canvas",
      x: 375,
      y: 30,
      zoom: 0,
    });
    expect(view.getViewState?.()).toMatchObject({
      type: "canvas",
      x: 375,
      y: 30,
      zoom: 0,
    });
  });

  it("restores persisted camera state and legacy pan/zoom state instead of fitting", async () => {
    const restored = mountView({
      state: {
        viewState: { type: "canvas", x: 120, y: -40, zoom: -0.5 },
      },
    });
    await flushAsync();
    expect(getActiveCanvas()!.camera.getState()).toEqual({
      type: "canvas",
      x: 120,
      y: -40,
      zoom: -0.5,
    });
    restored.view.dispose();

    const legacy = mountView({
      state: {
        viewState: { type: "canvas", pan: { x: 100, y: 80 }, zoom: 2 },
      },
    });
    await flushAsync();
    const expectedZoom = Math.log2(2);
    const expectedScale = 2;
    expect(getActiveCanvas()!.camera.getState()).toMatchObject({
      type: "canvas",
      zoom: expectedZoom,
      x: (1000 / 2 - 100) / expectedScale,
      y: (800 / 2 - 80) / expectedScale,
    });
    legacy.view.dispose();
  });

  it("wires the active canvas command handle to create nodes, route file drops, and clear on dispose", async () => {
    const { view, container } = mountView();
    await flushAsync();

    const handle = getActiveCanvas()!;
    expect(handle.nodeSelectionCount()).toBe(0);
    handle.addGroup();
    handle.addLink();
    expect(handle.scene.nodes.size).toBe(4);

    handle.resetScene?.({ nodes: [], edges: [] });
    expect(handle.scene.nodes.size).toBe(0);

    const { canvasFileDropAt } = await import("./index");
    expect(canvasFileDropAt(500, 400, "notes/photo.png")).toBe(true);
    expect(handle.scene.nodes.size).toBe(1);
    const dropped = Array.from(handle.scene.nodes.values())[0]!;
    expect(dropped).toMatchObject({ type: "file", file: "notes/photo.png" });

    view.onHide?.();
    expect(getActiveCanvas()).toBeNull();
    view.onShow?.();
    expect(getActiveCanvas()).toBe(handle);

    view.dispose();
    expect(getActiveCanvas()).toBeNull();
    expect(container.querySelector(".canvas-wrapper")).toBeNull();
  });

  it("cleans up the view-state provider on dispose", async () => {
    const { view, viewStates } = mountView();
    await flushAsync();
    expect(viewStates.size).toBe(1);
    view.dispose();
    expect(viewStates.size).toBe(0);
  });

  it("updates state when leaf path or doc epoch changes", async () => {
    const opened = makeOpened();
    const { view, leaf, opened: openedRef } = mountView({ opened });
    await flushAsync();
    expect(openedRef.saved).toEqual([]);

    opened.content = JSON.stringify({
      nodes: [{ id: "replaced", type: "text", text: "Next", x: 0, y: 0, width: 250, height: 60 }],
      edges: [],
    });
    view.updateState?.({
      path: "boards/next.canvas",
      docEpoch: 2,
    });
    await flushAsync();
    expect(opened.openCalls).toEqual(["boards/plan.canvas", "boards/next.canvas"]);
    expect(getActiveCanvas()!.scene.nodes.has("replaced")).toBe(true);
    expect(leaf.viewType).toBe("canvas");
  });

  it("lets newer system clipboard text win over a stale in-memory canvas payload", async () => {
    let systemText = "";
    vi.stubGlobal("navigator", {
      clipboard: {
        writeText: async (text: string) => {
          systemText = text;
        },
        readText: async () => systemText,
      },
    });
    const store = new CanvasSceneStore();
    store.load(SAMPLE_DOC);
    const camera = new CanvasCamera(1000, 800);
    camera.setViewport(0, 0, 0, true);
    const wrapper = document.createElement("div");
    document.body.appendChild(wrapper);
    const selection = new Set(["n1", "n2"]);
    let counter = 0;
    const transfer = createCanvasTransfer({
      wrapperEl: wrapper,
      store,
      camera,
      selection,
      leafId: "leaf-canvas-1",
      createId: (prefix) => `${prefix}-${(counter += 1)}`,
      endpoints: {} as never,
      actions: {} as never,
      isReadOnly: () => false,
      selectionChanged: () => {},
      requestRender: () => {},
    });
    cleanups.push(() => transfer.destroy());

    transfer.copy();
    await Promise.resolve();
    expect(systemText).toBe("One\nTwo");
    await transfer.paste();
    expect(store.nodes.size).toBe(4);
    expect(selection.size).toBe(2);

    systemText = "external clipboard text";
    await transfer.paste();
    expect(store.nodes.size).toBe(5);
    expect(selection.size).toBe(1);
    const pasted = Array.from(store.nodes.values())[4]!;
    expect(pasted).toMatchObject({ type: "text", text: "external clipboard text" });
  });

  it("anchors a single selected edge above its Bezier midpoint and keeps bbox anchoring for nodes", () => {
    const store = new CanvasSceneStore();
    store.load(SAMPLE_DOC);
    const camera = new CanvasCamera(1000, 800);
    camera.setViewport(0, 0, 0, true);
    const wrapperEl = document.createElement("div");
    const input = {
      chrome: {} as CanvasChromeHost,
      wrapperEl,
      store,
      camera,
      selection: new Set<string>(),
      readOnly: false,
      dragging: false,
      resizing: false,
      editing: false,
      snapToGrid: false,
      snapToObjects: false,
    };
    const edgeState = computeCanvasSelectionState({
      ...input,
      selection: new Set(["e1"]),
    });
    expect(edgeState.anchor).toEqual({ x: 875, y: 410 });
    const nodeState = computeCanvasSelectionState({
      ...input,
      selection: new Set(["n1"]),
    });
    expect(nodeState.anchor).toEqual({ x: 625, y: 400 });
    camera.setViewport(0, 0, -1, true);
    const zoomed = computeCanvasSelectionState({
      ...input,
      selection: new Set(["e1"]),
    });
    expect(zoomed.anchor).toEqual({ x: 687.5, y: 395 });
  });
});
