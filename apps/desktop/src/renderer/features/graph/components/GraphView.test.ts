// @vitest-environment jsdom
import {
  EventBus,
  ViewStateRegistry,
  type AppHub,
  type ViewMountContext,
  type WorkspaceLeafHandle,
} from "@workspace/app-api";
import {
  DisposableStore,
  signal,
  type Signal,
} from "@workspace/utils/pure";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

beforeAll(() => {
  if (!Element.prototype.getAnimations) {
    Element.prototype.getAnimations = () => [];
  }
});
import type {
  GraphEngineController,
  NativeGraphEngineOptions,
} from "../hooks/use-graph-engine/engine";
import { GraphSessionService } from "../lib/graphSessionService";
import type { HoverState, MenuState } from "../lib/interactions";
import { createGraphView } from "./GraphView";

interface FakeEngineHarness {
  readonly controller: GraphEngineController;
  readonly loaded: Signal<boolean>;
  readonly error: Signal<string | null>;
  readonly hover: Signal<HoverState | null>;
  readonly preview: Signal<{ excerpt: string } | null>;
  readonly menu: Signal<MenuState | null>;
  readonly options: NativeGraphEngineOptions;
  readonly start: ReturnType<typeof vi.fn>;
  readonly retry: ReturnType<typeof vi.fn>;
  readonly setVisible: ReturnType<typeof vi.fn>;
  readonly recolor: ReturnType<typeof vi.fn>;
  readonly refreshDisplay: ReturnType<typeof vi.fn>;
  readonly rebuild: ReturnType<typeof vi.fn>;
  readonly startProgression: ReturnType<typeof vi.fn>;
  readonly startRadialProgression: ReturnType<typeof vi.fn>;
  readonly stopProgression: ReturnType<typeof vi.fn>;
  readonly centerOn: ReturnType<typeof vi.fn>;
  readonly refit: ReturnType<typeof vi.fn>;
  readonly syncCamera: ReturnType<typeof vi.fn>;
  readonly closeMenu: ReturnType<typeof vi.fn>;
  readonly updateForces: ReturnType<typeof vi.fn>;
  readonly dispose: ReturnType<typeof vi.fn>;
}

function createFakeEngine(options: NativeGraphEngineOptions): FakeEngineHarness {
  const loaded = signal(true);
  const error = signal<string | null>(null);
  const hover = signal<HoverState | null>(null);
  const preview = signal<{ excerpt: string } | null>(null);
  const menu = signal<MenuState | null>(null);
  const start = vi.fn(() => true);
  const retry = vi.fn(() => true);
  const setVisible = vi.fn();
  const recolor = vi.fn();
  const refreshDisplay = vi.fn();
  const rebuild = vi.fn();
  const startProgression = vi.fn();
  const startRadialProgression = vi.fn();
  const stopProgression = vi.fn();
  const centerOn = vi.fn();
  const refit = vi.fn();
  const syncCamera = vi.fn();
  const closeMenu = vi.fn(() => menu.set(null));
  const updateForces = vi.fn();
  const dispose = vi.fn();

  const controller: GraphEngineController = {
    loaded,
    error,
    hover,
    preview,
    menu,
    pathsRef: { current: ["notes/Alpha.md", "#topic", "folder"] },
    isFolderRef: { current: [false, false, true] },
    viewRef: { current: { scale: 1, ox: 0, oy: 0, placed: false } },
    start,
    retry,
    setVisible,
    recolor,
    refreshDisplay,
    rebuild,
    startProgression,
    startRadialProgression,
    stopProgression,
    centerOn,
    refit,
    syncCamera,
    closeMenu,
    updateForces,
    dispose,
  };

  return {
    controller,
    loaded,
    error,
    hover,
    preview,
    menu,
    options,
    start,
    retry,
    setVisible,
    recolor,
    refreshDisplay,
    rebuild,
    startProgression,
    startRadialProgression,
    stopProgression,
    centerOn,
    refit,
    syncCamera,
    closeMenu,
    updateForces,
    dispose,
  };
}

function makeCtx(options: {
  id?: string;
  initialViewState?: Record<string, unknown>;
  visible?: boolean;
}) {
  const events = new EventBus();
  const viewStates = new ViewStateRegistry();
  const disposables = new DisposableStore();
  const app = {
    events,
    viewStates,
    vault: { vaultPath: "/vault" },
    endpoints: {
      queries: {
        open_note: vi.fn(async () => ({ ok: true, value: "note body" })),
      },
    },
  } as unknown as AppHub;

  const leaf = {
    id: options.id ?? "graph-leaf-1",
    viewType: "graph",
    state: options.initialViewState ?? {},
    contentEl: document.createElement("div"),
    pinned: false,
    isVisible: () => options.visible ?? true,
    getViewState: () => options.initialViewState,
    setViewState: vi.fn(),
    setTitle: vi.fn(),
    focus: vi.fn(),
    dispose: vi.fn(),
  } as unknown as WorkspaceLeafHandle;

  const ctx: ViewMountContext = {
    app,
    leaf,
    disposables,
    registerViewStateProvider: (provider) => viewStates.register(leaf.id, provider),
  };

  return { events, viewStates, disposables, ctx, leaf };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("createGraphView (native BasaltView)", () => {
  it("mounts toolbar and canvases, preserves viewState/camera, and cleans up graph sessions", async () => {
    const closeTransport = vi.fn(async () => true);
    const graphSessions = new GraphSessionService({
      open: async () => new Uint8Array(0),
      step: async () => new Uint8Array(0),
      close: closeTransport,
    });
    const sessionId = graphSessions.createSession("graph-leaf-1");

    let harness!: FakeEngineHarness;
    const scheduleWorkspaceSave = vi.fn();
    const { ctx, viewStates, events } = makeCtx({
      id: "graph-leaf-1",
      initialViewState: {
        type: "graph",
        local: true,
        localRoot: "notes/Alpha.md",
        controlsOpen: false,
        camera: { scale: 2, ox: 40, oy: -12 },
      },
    });
    const container = document.createElement("div");
    document.body.appendChild(container);

    const view = createGraphView({
      graphSessions,
      scheduleWorkspaceSave,
      createEngine: (opts) => {
        harness = createFakeEngine(opts);
        return harness.controller;
      },
    });
    view.mount(container, ctx);

    expect(harness.start).toHaveBeenCalledTimes(1);
    expect(harness.controller.viewRef.current).toEqual({
      scale: 2,
      ox: 40,
      oy: -12,
      placed: true,
    });
    expect(harness.syncCamera).toHaveBeenCalledTimes(1);
    expect(graphSessions.getLeafHandle("graph-leaf-1")).toBeDefined();

    // Local graph hides radial ripple button and starts with controls collapsed.
    const rippleBtn = container.querySelector(
      'button[aria-label="Start radial ripple animation"]',
    ) as HTMLButtonElement;
    expect(rippleBtn.hidden).toBe(true);
    expect(container.querySelector("[data-graph-controls]")).toBeNull();

    // Open controls overlay via toolbar button and schedule workspace save.
    const settingsBtn = container.querySelector(
      'button[aria-label="Graph settings"]',
    ) as HTMLButtonElement;
    settingsBtn.click();
    expect(container.querySelector("[data-graph-controls]")).toBeTruthy();

    vi.advanceTimersByTime(400);
    expect(scheduleWorkspaceSave).toHaveBeenCalledTimes(1);

    // Harvested view state preserves camera and local root.
    expect(viewStates.harvest("graph-leaf-1")).toMatchObject({
      type: "graph",
      local: true,
      localRoot: "notes/Alpha.md",
      controlsOpen: true,
      camera: { scale: 2, ox: 40, oy: -12 },
    });

    // Vault reset stops progression safely and releases native session on service reset.
    events.emit("vault:reset", {
      ingressEpoch: 1,
      generation: 1,
      reason: "vault-switch",
    });
    expect(harness.stopProgression).toHaveBeenCalledTimes(1);

    // Dispose unmounts DOM, unregisters leaf & view state, and disposes engine.
    graphSessions.reset();
    expect(closeTransport).toHaveBeenCalledWith(sessionId);
    expect(graphSessions.activeSessionCount).toBe(0);

    view.dispose();
    expect(harness.dispose).toHaveBeenCalledTimes(1);
    expect(graphSessions.getLeafHandle("graph-leaf-1")).toBeUndefined();
    expect(viewStates.size).toBe(0);
    expect(container.children).toHaveLength(0);
  });

  it("suspends on hide, resumes on show, and gates active-note subscriptions", () => {
    let activeNoteCb: ((note: { path: string } | null) => void) | null = null;
    const unsubscribeActiveNote = vi.fn();
    let harness!: FakeEngineHarness;

    const { ctx } = makeCtx({
      visible: false,
      initialViewState: { type: "graph", local: true, localRoot: "notes/A.md" },
    });
    const container = document.createElement("div");
    document.body.appendChild(container);

    const view = createGraphView({
      getActiveNote: () => ({ path: "notes/A.md" }),
      onActiveNoteChanged: (cb) => {
        activeNoteCb = cb;
        return unsubscribeActiveNote;
      },
      createEngine: (opts) => {
        harness = createFakeEngine(opts);
        return harness.controller;
      },
    });

    view.mount(container, ctx);
    expect(harness.options.initialVisible).toBe(false);
    expect(activeNoteCb).toBeNull();

    view.onShow?.();
    expect(harness.setVisible).toHaveBeenLastCalledWith(true);
    expect(activeNoteCb).not.toBeNull();

    activeNoteCb!({ path: "notes/B.md" });
    vi.advanceTimersByTime(120);
    expect(harness.rebuild).toHaveBeenCalledTimes(1);

    view.onHide?.();
    expect(harness.setVisible).toHaveBeenLastCalledWith(false);
    expect(unsubscribeActiveNote).toHaveBeenCalledTimes(1);

    view.dispose();
  });

  it("renders error retry, loading state, hover excerpt tooltip, and reset action", () => {
    let harness!: FakeEngineHarness;
    const { ctx } = makeCtx({});
    const container = document.createElement("div");
    document.body.appendChild(container);

    const view = createGraphView({
      createEngine: (opts) => {
        harness = createFakeEngine(opts);
        return harness.controller;
      },
    });
    view.mount(container, ctx);

    const tooltip = container.querySelector("[data-graph-tooltip]") as HTMLDivElement;
    expect(tooltip.hidden).toBe(true);

    harness.hover.set({ x: 100, y: 200, isTag: false, isFolder: false } as HoverState);
    harness.preview.set({ excerpt: "Hello excerpt" });
    expect(tooltip.hidden).toBe(false);
    expect(tooltip.textContent).toBe("Hello excerpt");

    // Tags hide the excerpt tooltip.
    harness.hover.set({ x: 100, y: 200, isTag: true, isFolder: false } as HoverState);
    expect(tooltip.hidden).toBe(true);

    // Error state shows Retry button that triggers engine.retry().
    harness.error.set("WebGL context unavailable");
    const retryBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Retry",
    )!;
    retryBtn.click();
    expect(harness.retry).toHaveBeenCalledTimes(1);

    // Restore default settings resets controls, stops progression, rebuilds, and refits.
    const resetBtn = container.querySelector(
      'button[aria-label="Restore default settings"]',
    ) as HTMLButtonElement;
    resetBtn.click();
    expect(harness.stopProgression).toHaveBeenCalledTimes(1);
    expect(harness.rebuild).toHaveBeenCalledTimes(1);
    expect(harness.refit).toHaveBeenCalledTimes(1);

    view.dispose();
  });

  it("routes context menu actions for note, tag, and folder targets", async () => {
    const openNote = vi.fn();
    const findLinkTarget = vi.fn((path: string) =>
      path === "folder" ? { type: "folder", path } : { type: "note", path },
    );
    const revealFolder = vi.fn();
    let harness!: FakeEngineHarness;

    const { ctx } = makeCtx({});
    const container = document.createElement("div");
    document.body.appendChild(container);

    const view = createGraphView({
      openNote,
      findLinkTarget,
      revealFolder,
      createEngine: (opts) => {
        harness = createFakeEngine(opts);
        return harness.controller;
      },
    });
    view.mount(container, ctx);

    harness.menu.set({ x: 10, y: 20, full: 0, isTag: false, isFolder: false } as MenuState);
    await Promise.resolve();
    const openItem = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ).find((el) => el.textContent?.trim() === "Open");
    openItem!.click();
    expect(openNote).toHaveBeenCalledWith("notes/Alpha.md", { mode: "current" });
    expect(harness.closeMenu).toHaveBeenCalledTimes(1);

    harness.menu.set({ x: 10, y: 20, full: 2, isTag: false, isFolder: true } as MenuState);
    await Promise.resolve();
    const revealItem = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
    ).find((el) => el.textContent?.trim() === "Reveal in Files");
    revealItem!.click();
    expect(revealFolder).toHaveBeenCalledWith("folder");

    view.dispose();
  });
});
