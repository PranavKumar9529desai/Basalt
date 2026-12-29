// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EventBus,
  ViewStateRegistry,
  type AppHub,
  type BasaltView,
  type ViewMountContext,
  type ViewStateUpdateMeta,
} from "@workspace/app-api";
import { Workspace } from "../features/workspace";
import { createWorkspaceEventSink, ViewRegistry } from "../shared/app";
import type { App } from "../shared/app/App";
import { registerNativeView } from "./registrations";
import { ViewHost } from "./viewHost";

interface LifecycleRecord {
  events: string[];
  updates: Array<{ state: unknown; meta?: ViewStateUpdateMeta }>;
  containerEl: HTMLElement | null;
  mountedEl: HTMLElement | null;
  scrollTop: number;
  instance: BasaltView;
}

function createHarness() {
  const events = new EventBus();
  const views = new ViewRegistry();
  const viewStates = new ViewStateRegistry();
  const workspace = new Workspace({
    views,
    events: createWorkspaceEventSink(events),
  });
  const app = {
    events,
    views,
    viewStates,
    workspace,
  } as unknown as App & AppHub;

  const hosts: ViewHost[] = [];
  const makeHost = (
    options: Partial<ConstructorParameters<typeof ViewHost>[0]> = {},
  ) => {
    const host = new ViewHost({
      app,
      workspace,
      ...options,
    });
    hosts.push(host);
    return host;
  };

  const cleanup = () => {
    for (const host of hosts) host.dispose();
    workspace.dispose();
    views.dispose();
    viewStates.clear();
    events.clear();
  };

  return { app, events, views, viewStates, workspace, makeHost, cleanup };
}

function createTrackingView(
  type: string,
  allRecords: Map<string, LifecycleRecord[]>,
  opts: {
    ctx?: ViewMountContext;
    registerExplicitProvider?: (ctx: ViewMountContext, rec: LifecycleRecord) => void;
    omitGetViewState?: boolean;
    onMountHook?: (ctx: ViewMountContext, rec: LifecycleRecord) => void;
  } = {},
): BasaltView {
  const leafId = opts.ctx?.leaf.id ?? "unknown";
  const record: LifecycleRecord = {
    events: [],
    updates: [],
    containerEl: null,
    mountedEl: null,
    scrollTop: 0,
    instance: null as unknown as BasaltView,
  };
  const view: BasaltView = {
    type,
    mount(containerEl, ctx) {
      record.containerEl = containerEl;
      const el = document.createElement("div");
      el.className = "native-probe";
      el.dataset.type = type;
      el.dataset.leafId = ctx.leaf.id;
      containerEl.appendChild(el);
      record.mountedEl = el;
      record.events.push("mount");
      opts.registerExplicitProvider?.(ctx, record);
      opts.onMountHook?.(ctx, record);
    },
    updateState(state, meta) {
      record.updates.push({ state: { ...(state as Record<string, unknown>) }, meta });
      record.events.push(meta?.isNavigation ? "navigate" : "updateState");
    },
    onShow() {
      record.events.push("onShow");
    },
    onHide() {
      record.events.push("onHide");
    },
    ...(opts.omitGetViewState
      ? {}
      : {
          getViewState() {
            record.events.push("getViewState");
            return { type, scrollTop: record.scrollTop };
          },
        }),
    dispose() {
      record.events.push("dispose");
      record.mountedEl?.remove();
    },
  };
  record.instance = view;
  const list = allRecords.get(leafId) ?? [];
  list.push(record);
  allRecords.set(leafId, list);
  return view;
}

describe("ViewHost", () => {
  const cleanups: Array<() => void> = [];

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  it("mounts lazily on first visibility for tabs and collapsed sidedocks", () => {
    const h = createHarness();
    cleanups.push(h.cleanup);
    const records = new Map<string, LifecycleRecord[]>();

    registerNativeView(h.app, {
      type: "note",
      name: "Note",
      createView: (ctx) => createTrackingView("note", records, { ctx }),
    });
    registerNativeView(h.app, {
      type: "outline",
      name: "Outline",
      placement: "dock",
      side: "right",
      createView: (ctx) => createTrackingView("outline", records, { ctx }),
    });

    const tabs = h.workspace.ensureRootTabs();
    const leafA = h.workspace.createLeaf("note", { path: "a.md" });
    const leafB = h.workspace.createLeaf("note", { path: "b.md" });
    tabs.insertChild(leafA);
    tabs.insertChild(leafB);
    tabs.setCurrentTab(0);
    h.workspace.setActiveLeaf(leafA);

    const dockLeaf = h.workspace.ensureSideLeaf("right", "outline");
    h.workspace.rightSplit.collapse();
    h.workspace.handleLayoutChange("dock");

    const host = h.makeHost();
    expect(host.isMounted(leafA.id)).toBe(true);
    expect(host.isMounted(leafB.id)).toBe(false);
    expect(host.isMounted(dockLeaf.id)).toBe(false);
    expect(records.get(leafA.id)?.[0]?.events).toEqual(["mount", "onShow"]);
    expect(records.get(leafB.id)).toBeUndefined();
    expect(records.get(dockLeaf.id)).toBeUndefined();

    // Activate hidden tab B -> mounts B lazily and hides A without unmounting A.
    h.workspace.setActiveLeaf(leafB);
    h.workspace.handleLayoutChange("split");

    expect(host.isMounted(leafA.id)).toBe(true);
    expect(host.isMounted(leafB.id)).toBe(true);
    expect(records.get(leafB.id)?.[0]?.events).toEqual(["mount", "onShow"]);
    expect(records.get(leafA.id)?.[0]?.events).toEqual([
      "mount",
      "onShow",
      "getViewState",
      "onHide",
    ]);

    // Expand right sidedock -> mounts dock leaf lazily.
    h.workspace.rightSplit.expand();
    h.workspace.handleLayoutChange("dock");
    expect(host.isMounted(dockLeaf.id)).toBe(true);
    expect(records.get(dockLeaf.id)?.[0]?.events).toEqual(["mount", "onShow"]);
  });

  it("keeps view and DOM identity across tab hide/restore and pane moves", () => {
    const h = createHarness();
    cleanups.push(h.cleanup);
    const records = new Map<string, LifecycleRecord[]>();

    registerNativeView(h.app, {
      type: "note",
      name: "Note",
      createView: (ctx) => createTrackingView("note", records, { ctx }),
    });

    const tabs = h.workspace.ensureRootTabs();
    const leafA = h.workspace.createLeaf("note", { path: "a.md" });
    const leafB = h.workspace.createLeaf("note", { path: "b.md" });
    tabs.insertChild(leafA);
    tabs.insertChild(leafB);
    tabs.setCurrentTab(0);
    h.workspace.setActiveLeaf(leafA);
    h.workspace.handleLayoutChange("split");

    const host = h.makeHost();
    const firstRecord = records.get(leafA.id)?.[0];
    expect(firstRecord).toBeDefined();
    const originalInstance = host.getMountedView(leafA.id);
    const originalEl = firstRecord?.mountedEl;

    // Hide then restore tab A.
    h.workspace.setActiveLeaf(leafB);
    h.workspace.handleLayoutChange("split");
    h.workspace.setActiveLeaf(leafA);
    h.workspace.handleLayoutChange("split");

    expect(records.get(leafA.id)).toHaveLength(1);
    expect(host.getMountedView(leafA.id)).toBe(originalInstance);
    expect(firstRecord?.mountedEl).toBe(originalEl);
    expect(leafA.contentEl.contains(originalEl!)).toBe(true);
    expect(firstRecord?.events).toEqual([
      "mount",
      "onShow",
      "getViewState",
      "onHide",
      "onShow",
    ]);

    // Move tab A into a newly split pane.
    const targetTabs = h.workspace.createTabs();
    h.workspace.rootSplit.insertChild(targetTabs);
    h.workspace.moveLeaf(leafA, targetTabs);
    h.workspace.setActiveLeaf(leafA);
    h.workspace.handleLayoutChange("split");

    expect(records.get(leafA.id)).toHaveLength(1);
    expect(host.getMountedView(leafA.id)).toBe(originalInstance);
    expect(firstRecord?.mountedEl).toBe(originalEl);
    expect(leafA.contentEl.contains(originalEl!)).toBe(true);
    expect(firstRecord?.events.includes("dispose")).toBe(false);
  });

  it("delivers explicit state and navigation updates and harvests previous file state", () => {
    const h = createHarness();
    cleanups.push(h.cleanup);
    const records = new Map<string, LifecycleRecord[]>();

    registerNativeView(h.app, {
      type: "markdown",
      name: "Markdown",
      createView: (ctx) => createTrackingView("markdown", records, { ctx }),
    });

    const tabs = h.workspace.ensureRootTabs();
    const leaf = h.workspace.createLeaf("markdown", { path: "first.md" });
    tabs.insertChild(leaf);
    h.workspace.setActiveLeaf(leaf);
    h.workspace.handleLayoutChange("split");

    h.makeHost();
    const rec = records.get(leaf.id)![0]!;
    rec.scrollTop = 240;

    // Non-navigation state update (e.g. view mode toggle).
    leaf.setViewState(
      { state: { ...leaf.state, viewMode: "reading" } },
      { pushHistory: false },
    );
    expect(rec.updates).toHaveLength(1);
    expect(rec.updates[0]?.meta?.isNavigation).toBe(false);
    expect(
      (rec.updates[0]?.state as Record<string, unknown> | undefined)?.viewMode,
    ).toBe("reading");

    // Navigation update to another note harvests scroll position under first.md.
    leaf.navigate({ viewType: "markdown", state: { path: "second.md" } });
    expect(rec.updates).toHaveLength(2);
    expect(rec.updates[1]?.meta?.isNavigation).toBe(true);
    expect(
      (rec.updates[1]?.state as Record<string, unknown> | undefined)?.path,
    ).toBe("second.md");
    expect(h.viewStates.getPendingFileState("first.md")).toEqual({
      type: "markdown",
      scrollTop: 240,
    });
  });

  it("disposes old view in order and harvests to old path on view-type switch", () => {
    const h = createHarness();
    cleanups.push(h.cleanup);
    const records = new Map<string, LifecycleRecord[]>();
    const order: string[] = [];

    const origRegister = h.viewStates.register.bind(h.viewStates);
    h.viewStates.register = (tabId, provider) => {
      const sub = origRegister(tabId, provider);
      return {
        dispose: () => {
          order.push("provider-unregister");
          sub.dispose();
        },
      };
    };

    registerNativeView(h.app, {
      type: "markdown",
      name: "Markdown",
      createView: (ctx) =>
        createTrackingView("markdown", records, {
          ctx,
          omitGetViewState: true,
          registerExplicitProvider: (mountCtx, rec) => {
            mountCtx.registerViewStateProvider?.({
              getViewState: () => {
                order.push("harvest");
                return { type: "markdown", scrollTop: rec.scrollTop };
              },
            });
            mountCtx.disposables.add(() => order.push("ctx-disposable"));
          },
        }),
    });
    registerNativeView(h.app, {
      type: "canvas",
      name: "Canvas",
      createView: (ctx) => createTrackingView("canvas", records, { ctx }),
    });

    const tabs = h.workspace.ensureRootTabs();
    const leaf = h.workspace.createLeaf("markdown", { path: "note.md" });
    tabs.insertChild(leaf);
    h.workspace.setActiveLeaf(leaf);
    h.workspace.handleLayoutChange("split");

    const host = h.makeHost();
    const mdRec = records.get(leaf.id)![0]!;
    mdRec.scrollTop = 99;
    const origHide = mdRec.instance.onHide!.bind(mdRec.instance);
    mdRec.instance.onHide = () => {
      order.push("onHide");
      origHide();
    };
    const origDispose = mdRec.instance.dispose.bind(mdRec.instance);
    mdRec.instance.dispose = () => {
      order.push("view-dispose");
      origDispose();
    };

    // Switch leaf type and path together: old view state is saved under note.md, not board.canvas.
    leaf.setViewState({ type: "canvas", state: { path: "board.canvas" } });

    expect(order).toEqual([
      "harvest",
      "onHide",
      "provider-unregister",
      "view-dispose",
      "ctx-disposable",
    ]);
    expect(h.viewStates.getPendingFileState("note.md")).toEqual({
      type: "markdown",
      scrollTop: 99,
    });
    expect(h.viewStates.getPendingFileState("board.canvas")).toBeUndefined();
    expect(host.getMountedView(leaf.id)?.type).toBe("canvas");
    expect(records.get(leaf.id)).toHaveLength(2);
    expect(leaf.contentEl.querySelectorAll(".native-probe")).toHaveLength(1);
    expect(
      leaf.contentEl.querySelector(".native-probe")?.getAttribute("data-type"),
    ).toBe("canvas");
  });

  it("registers view-state providers automatically and unregisters them on leaf close", () => {
    const h = createHarness();
    cleanups.push(h.cleanup);
    const records = new Map<string, LifecycleRecord[]>();

    registerNativeView(h.app, {
      type: "markdown",
      name: "Markdown",
      createView: (ctx) => createTrackingView("markdown", records, { ctx }),
    });

    const tabs = h.workspace.ensureRootTabs();
    const leaf = h.workspace.createLeaf("markdown", { path: "doc.md" });
    tabs.insertChild(leaf);
    h.workspace.setActiveLeaf(leaf);
    h.workspace.handleLayoutChange("split");

    const host = h.makeHost();
    const rec = records.get(leaf.id)![0]!;
    rec.scrollTop = 310;

    expect(h.viewStates.size).toBe(1);
    expect(h.viewStates.harvest(leaf.id)).toEqual({
      type: "markdown",
      scrollTop: 310,
    });

    h.workspace.closeLeaf(leaf);
    expect(host.isMounted(leaf.id)).toBe(false);
    expect(h.viewStates.size).toBe(0);
    expect(h.viewStates.getPendingFileState("doc.md")).toEqual({
      type: "markdown",
      scrollTop: 310,
    });
    expect(rec.events.at(-1)).toBe("dispose");
  });

  it("does not overwrite an explicit view-state provider registered during mount", () => {
    const h = createHarness();
    cleanups.push(h.cleanup);
    const records = new Map<string, LifecycleRecord[]>();

    registerNativeView(h.app, {
      type: "markdown",
      name: "Markdown",
      createView: (ctx) =>
        createTrackingView("markdown", records, {
          ctx,
          registerExplicitProvider: (mountCtx) => {
            mountCtx.registerViewStateProvider?.({
              getViewState: () => ({ source: "explicit" }),
            });
          },
        }),
    });

    const tabs = h.workspace.ensureRootTabs();
    const leaf = h.workspace.createLeaf("markdown", { path: "doc.md" });
    tabs.insertChild(leaf);
    h.workspace.setActiveLeaf(leaf);
    h.workspace.handleLayoutChange("split");

    h.makeHost();
    expect(h.viewStates.harvest(leaf.id)).toEqual({ source: "explicit" });
  });

  it("replaces an unavailable placeholder when the real native view registers later", () => {
    const h = createHarness();
    cleanups.push(h.cleanup);
    const records = new Map<string, LifecycleRecord[]>();

    const tabs = h.workspace.ensureRootTabs();
    const leaf = h.workspace.createLeaf("late-plugin-view");
    tabs.insertChild(leaf);
    h.workspace.setActiveLeaf(leaf);
    h.workspace.handleLayoutChange("split");

    const host = h.makeHost();
    expect(
      leaf.contentEl
        .querySelector("[data-view-unavailable-reason]")
        ?.getAttribute("data-view-unavailable-reason"),
    ).toBe("unregistered");

    registerNativeView(h.app, {
      type: "late-plugin-view",
      name: "Late Plugin View",
      createView: (ctx) =>
        createTrackingView("late-plugin-view", records, { ctx }),
    });

    expect(host.getMountedView(leaf.id)?.type).toBe("late-plugin-view");
    expect(
      leaf.contentEl.querySelector("[data-view-unavailable-reason]"),
    ).toBeNull();
    expect(records.get(leaf.id)?.[0]?.events).toEqual(["mount", "onShow"]);
  });

  it("isolates throwing mount callbacks without leaking disposables or breaking siblings", () => {
    const h = createHarness();
    cleanups.push(h.cleanup);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    cleanups.push(() => errorSpy.mockRestore());

    let cleanedUp = false;
    registerNativeView(h.app, {
      type: "broken",
      name: "Broken",
      createView: () => ({
        type: "broken",
        mount(_el, ctx) {
          ctx.disposables.add(() => {
            cleanedUp = true;
          });
          throw new Error("mount failed");
        },
        dispose() {},
      }),
    });
    const records = new Map<string, LifecycleRecord[]>();
    registerNativeView(h.app, {
      type: "healthy",
      name: "Healthy",
      createView: (ctx) => createTrackingView("healthy", records, { ctx }),
    });

    const tabs = h.workspace.ensureRootTabs();
    const badLeaf = h.workspace.createLeaf("broken");
    const goodLeaf = h.workspace.createLeaf("healthy");
    tabs.insertChild(badLeaf);
    tabs.insertChild(goodLeaf);
    tabs.setCurrentTab(0);
    h.workspace.setActiveLeaf(badLeaf);
    h.workspace.handleLayoutChange("split");

    const host = h.makeHost();
    expect(cleanedUp).toBe(true);
    expect(host.isMounted(badLeaf.id)).toBe(false);
    expect(errorSpy.mock.calls.length).toBeGreaterThanOrEqual(1);

    h.workspace.setActiveLeaf(goodLeaf);
    h.workspace.handleLayoutChange("split");
    expect(host.isMounted(goodLeaf.id)).toBe(true);
    expect(records.get(goodLeaf.id)?.[0]?.events).toEqual(["mount", "onShow"]);
  });

  it("sheds clean hidden opt-in leaves after idleShedMs and restores state on next show", () => {
    vi.useFakeTimers();
    cleanups.push(() => vi.useRealTimers());
    const h = createHarness();
    const isDirty = vi.fn(() => false);
    (h.app as { documentAuthority?: unknown }).documentAuthority = { isDirty };
    cleanups.push(h.cleanup);
    const records = new Map<string, LifecycleRecord[]>();

    registerNativeView(h.app, {
      type: "drawing",
      name: "Drawing",
      idleShedMs: 1_000,
      createView: (ctx) => createTrackingView("drawing", records, { ctx }),
    });
    registerNativeView(h.app, {
      type: "note",
      name: "Note",
      createView: (ctx) => createTrackingView("note", records, { ctx }),
    });

    const tabs = h.workspace.ensureRootTabs();
    const drawLeaf = h.workspace.createLeaf("drawing", { path: "sketch.excalidraw.md" });
    const noteLeaf = h.workspace.createLeaf("note", { path: "other.md" });
    tabs.insertChild(drawLeaf);
    tabs.insertChild(noteLeaf);
    tabs.setCurrentTab(0);
    h.workspace.setActiveLeaf(drawLeaf);
    h.workspace.handleLayoutChange("split");

    const host = h.makeHost();
    const first = records.get(drawLeaf.id)![0]!;
    first.scrollTop = 420;

    // Hide drawing leaf; before TTL it stays mounted.
    h.workspace.setActiveLeaf(noteLeaf);
    h.workspace.handleLayoutChange("split");
    vi.advanceTimersByTime(999);
    expect(host.isMounted(drawLeaf.id)).toBe(true);

    // At TTL, clean leaf is harvested, disposed, and viewState stored on leaf.
    vi.advanceTimersByTime(1);
    expect(isDirty).toHaveBeenCalledWith("sketch.excalidraw.md");
    expect(host.isMounted(drawLeaf.id)).toBe(false);
    expect(first.events.at(-1)).toBe("dispose");
    expect(drawLeaf.state.viewState).toEqual({ type: "drawing", scrollTop: 420 });

    // Showing the leaf again transparently remounts it with the saved state.
    h.workspace.setActiveLeaf(drawLeaf);
    h.workspace.handleLayoutChange("split");
    expect(host.isMounted(drawLeaf.id)).toBe(true);
    expect(records.get(drawLeaf.id)).toHaveLength(2);
    expect(records.get(drawLeaf.id)![1]!.events).toEqual(["mount", "onShow"]);
  });

  it("never sheds a hidden leaf whose document lease is dirty", () => {
    vi.useFakeTimers();
    cleanups.push(() => vi.useRealTimers());
    const h = createHarness();
    (h.app as { documentAuthority?: unknown }).documentAuthority = {
      isDirty: () => true,
    };
    cleanups.push(h.cleanup);
    const records = new Map<string, LifecycleRecord[]>();

    registerNativeView(h.app, {
      type: "drawing",
      name: "Drawing",
      idleShedMs: 500,
      createView: (ctx) => createTrackingView("drawing", records, { ctx }),
    });
    registerNativeView(h.app, {
      type: "note",
      name: "Note",
      createView: (ctx) => createTrackingView("note", records, { ctx }),
    });

    const tabs = h.workspace.ensureRootTabs();
    const drawLeaf = h.workspace.createLeaf("drawing", { path: "dirty.excalidraw.md" });
    const noteLeaf = h.workspace.createLeaf("note", { path: "other.md" });
    tabs.insertChild(drawLeaf);
    tabs.insertChild(noteLeaf);
    tabs.setCurrentTab(0);
    h.workspace.setActiveLeaf(drawLeaf);
    h.workspace.handleLayoutChange("split");

    const host = h.makeHost();
    h.workspace.setActiveLeaf(noteLeaf);
    h.workspace.handleLayoutChange("split");
    vi.advanceTimersByTime(1_000);
    expect(host.isMounted(drawLeaf.id)).toBe(true);
  });

  it("cancels idle shedding if the leaf becomes visible before TTL elapses", () => {
    vi.useFakeTimers();
    cleanups.push(() => vi.useRealTimers());
    const h = createHarness();
    (h.app as { documentAuthority?: unknown }).documentAuthority = {
      isDirty: () => false,
    };
    cleanups.push(h.cleanup);
    const records = new Map<string, LifecycleRecord[]>();

    registerNativeView(h.app, {
      type: "drawing",
      name: "Drawing",
      idleShedMs: 1_000,
      createView: (ctx) => createTrackingView("drawing", records, { ctx }),
    });
    registerNativeView(h.app, {
      type: "note",
      name: "Note",
      createView: (ctx) => createTrackingView("note", records, { ctx }),
    });

    const tabs = h.workspace.ensureRootTabs();
    const drawLeaf = h.workspace.createLeaf("drawing", { path: "quick.excalidraw.md" });
    const noteLeaf = h.workspace.createLeaf("note", { path: "other.md" });
    tabs.insertChild(drawLeaf);
    tabs.insertChild(noteLeaf);
    tabs.setCurrentTab(0);
    h.workspace.setActiveLeaf(drawLeaf);
    h.workspace.handleLayoutChange("split");

    const host = h.makeHost();
    const original = host.getMountedView(drawLeaf.id);
    h.workspace.setActiveLeaf(noteLeaf);
    h.workspace.handleLayoutChange("split");
    vi.advanceTimersByTime(600);
    h.workspace.setActiveLeaf(drawLeaf);
    h.workspace.handleLayoutChange("split");
    vi.advanceTimersByTime(2_000);
    expect(host.isMounted(drawLeaf.id)).toBe(true);
    expect(host.getMountedView(drawLeaf.id)).toBe(original);
    expect(records.get(drawLeaf.id)).toHaveLength(1);
  });
});
