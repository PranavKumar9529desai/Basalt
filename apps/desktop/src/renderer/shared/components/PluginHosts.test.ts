// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EventBus,
  ViewStateRegistry,
  type AppHub,
  type BasaltView,
  type ViewMountContext,
  type WorkspaceLeafHandle,
} from "@workspace/app-api";
import { DisposableStore } from "@workspace/utils/pure";
import { createPluginDockView, type PluginEventBusLike } from "./PluginViewHost";
import { createPluginLeafView } from "./PluginLeafHost";
import {
  createPluginIframeView,
  normalizePluginUiDir,
  type PluginIframeWorkspaceLike,
} from "./PluginIframeLeaf";

vi.mock("@workspace/platform", () => ({
  convertFileSrc: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
}));

function makeEventBus() {
  const handlers = new Map<string, Set<(payload: unknown) => void>>();
  const emitted: Array<{ name: string; payload: unknown }> = [];
  const bus: PluginEventBusLike = {
    on(eventName, handler) {
      let set = handlers.get(eventName);
      if (!set) {
        set = new Set();
        handlers.set(eventName, set);
      }
      set.add(handler);
      return () => {
        set?.delete(handler);
        if (set && set.size === 0) handlers.delete(eventName);
      };
    },
    emit(eventName, payload) {
      emitted.push({ name: eventName, payload });
      for (const handler of handlers.get(eventName) ?? []) handler(payload);
    },
  };
  return {
    bus,
    emitted,
    listenerCount: (name: string) => handlers.get(name)?.size ?? 0,
    pushLocal: (name: string, payload: unknown) => {
      for (const handler of handlers.get(name) ?? []) handler(payload);
    },
  };
}

function makeMountContext(
  leafId: string,
  viewType: string,
  state: Record<string, unknown> = {},
): { ctx: ViewMountContext; containerEl: HTMLDivElement; disposables: DisposableStore } {
  const containerEl = document.createElement("div");
  const disposables = new DisposableStore();
  const leaf: WorkspaceLeafHandle = {
    id: leafId,
    viewType,
    state,
    contentEl: containerEl,
    pinned: false,
    getViewState: () => ({ type: viewType, state }),
    getTitle: () => viewType,
    setViewState() {},
    setTitle() {},
    focus() {},
    dispose() {},
    canGoBack: () => false,
    canGoForward: () => false,
    goBack: () => false,
    goForward: () => false,
    goToHistory: () => false,
    getHistorySnapshot: () => ({ entries: [], index: -1 }),
  };
  const app = {
    events: new EventBus(),
    viewStates: new ViewStateRegistry(),
  } as unknown as AppHub;
  return {
    ctx: { app, leaf, disposables },
    containerEl,
    disposables,
  };
}

function unmount(view: BasaltView, disposables: DisposableStore): void {
  view.dispose();
  disposables.dispose();
}

describe("PluginViewHost (native BasaltView)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    vi.restoreAllMocks();
  });

  it("mounts, updates on view and state channels, and cleans up on dispose", () => {
    const { bus, listenerCount, pushLocal } = makeEventBus();
    const { ctx, containerEl, disposables } = makeMountContext("leaf-1", "demo-view");
    const view = createPluginDockView({
      viewId: "demo-view",
      title: "Demo Dock",
      pluginId: "com.example.demo",
      eventBus: bus,
    });

    view.mount(containerEl, ctx);
    expect(containerEl.textContent).toContain("Demo Dock");
    expect(containerEl.textContent).toContain("com.example.demo");
    expect(containerEl.textContent).toContain("Ready for plugin updates");
    expect(listenerCount("com.example.demo:view:demo-view")).toBe(1);
    expect(listenerCount("com.example.demo:state")).toBe(1);

    pushLocal("com.example.demo:view:demo-view", JSON.stringify({ count: 42 }));
    expect(containerEl.querySelector("pre")?.textContent).toContain('"count": 42');

    pushLocal("com.example.demo:state", ["alpha", "beta"]);
    expect(containerEl.querySelectorAll("li")).toHaveLength(2);

    pushLocal("com.example.demo:view:demo-view", "plain text");
    expect(containerEl.querySelector("p")?.textContent).toBe("plain text");

    view.updateState?.({ title: "Renamed Dock" });
    expect(containerEl.querySelector("h2")?.textContent).toBe("Renamed Dock");

    view.onHide?.();
    expect(containerEl.querySelector("[data-basalt-plugin-view]")?.getAttribute("data-view-visible")).toBe("false");
    view.onShow?.();
    expect(containerEl.querySelector("[data-basalt-plugin-view]")?.getAttribute("data-view-visible")).toBe("true");

    unmount(view, disposables);
    expect(listenerCount("com.example.demo:view:demo-view")).toBe(0);
    expect(listenerCount("com.example.demo:state")).toBe(0);
    expect(containerEl.children).toHaveLength(0);
  });
});

describe("PluginLeafHost (native BasaltView)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("mounts, rebinds tab channel on updateState, and cleans up on dispose", () => {
    const { bus, listenerCount, pushLocal } = makeEventBus();
    const { ctx, containerEl, disposables } = makeMountContext("leaf-9", "demo-leaf", {
      tabId: "tab-1",
      path: "notes/a.md",
      title: "Note A",
    });
    const view = createPluginLeafView({
      leafType: "demo-leaf",
      pluginId: "com.example.leaf",
      eventBus: bus,
    });

    view.mount(containerEl, ctx);
    expect(containerEl.textContent).toContain("Note A");
    expect(containerEl.textContent).toContain("Target: notes/a.md");
    expect(containerEl.textContent).toContain("Leaf leaf-9");
    expect(listenerCount("com.example.leaf:leaf:demo-leaf")).toBe(1);
    expect(listenerCount("com.example.leaf:leaf:tab-1")).toBe(1);
    expect(listenerCount("com.example.leaf:state")).toBe(1);

    pushLocal("com.example.leaf:leaf:tab-1", '{"ok":true}');
    expect(containerEl.querySelector("pre")?.textContent).toContain('"ok": true');

    view.updateState?.({ tabId: "tab-2", path: "notes/b.md", title: "Note B" });
    expect(containerEl.textContent).toContain("Note B");
    expect(listenerCount("com.example.leaf:leaf:tab-1")).toBe(0);
    expect(listenerCount("com.example.leaf:leaf:tab-2")).toBe(1);

    unmount(view, disposables);
    expect(listenerCount("com.example.leaf:leaf:demo-leaf")).toBe(0);
    expect(listenerCount("com.example.leaf:leaf:tab-2")).toBe(0);
    expect(listenerCount("com.example.leaf:state")).toBe(0);
    expect(containerEl.children).toHaveLength(0);
  });
});

describe("PluginIframeLeaf (native BasaltView)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    document.documentElement.removeAttribute("data-theme");
    vi.restoreAllMocks();
  });

  it("normalizes Windows separators while preserving POSIX paths", () => {
    expect(normalizePluginUiDir("C:\\vault\\.basalt\\plugins\\p1\\ui\\")).toBe(
      "C:/vault/.basalt/plugins/p1/ui",
    );
    expect(normalizePluginUiDir("/vault/.basalt/plugins/p1/ui///")).toBe(
      "/vault/.basalt/plugins/p1/ui",
    );
  });

  it("bridges postMessage events, rejects foreign sources, preserves frame across hide/show, and disposes cleanly", async () => {
    const { bus, emitted, listenerCount, pushLocal } = makeEventBus();
    const { ctx, containerEl, disposables } = makeMountContext("leaf-if", "pomodoro", {
      tabId: "tab-if",
    });

    const leftSplit = {
      collapsed: false,
      collapse: vi.fn(() => {
        leftSplit.collapsed = true;
      }),
      expand: vi.fn(() => {
        leftSplit.collapsed = false;
      }),
    };
    const rightSplit = {
      collapsed: false,
      collapse: vi.fn(() => {
        rightSplit.collapsed = true;
      }),
      expand: vi.fn(() => {
        rightSplit.collapsed = false;
      }),
    };
    const workspace: PluginIframeWorkspaceLike = { leftSplit, rightSplit };

    const view = createPluginIframeView({
      leafType: "pomodoro",
      pluginId: "com.example.pomodoro",
      uiDir: "/vault/.basalt/plugins/pomodoro/ui",
      eventBus: bus,
      getWorkspace: () => workspace,
    });

    view.mount(containerEl, ctx);
    const frame = containerEl.querySelector("iframe");
    expect(frame).not.toBeNull();
    expect(frame?.getAttribute("sandbox")).toBe("allow-scripts");
    expect(frame?.getAttribute("src")).toContain("asset://localhost/");

    const fakeWindow = { postMessage: vi.fn(), focus: vi.fn() };
    Object.defineProperty(frame!, "contentWindow", {
      configurable: true,
      value: fakeWindow,
    });

    // Ignore messages from a foreign source window.
    window.dispatchEvent(
      new MessageEvent("message", {
        source: {} as Window,
        data: { kind: "basalt:emit", name: "com.example.pomodoro:evil", payload: "x" },
      }),
    );
    expect(emitted).toHaveLength(0);

    // basalt:ready sends resolved theme and emits ui:request.
    window.dispatchEvent(
      new MessageEvent("message", {
        source: fakeWindow as unknown as Window,
        data: { kind: "basalt:ready" },
      }),
    );
    expect(fakeWindow.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "basalt:theme" }),
      "*",
    );
    expect(emitted).toContainEqual({
      name: "com.example.pomodoro:ui:request",
      payload: "",
    });

    // Host -> iframe relay on all 3 channels.
    pushLocal("com.example.pomodoro:leaf:pomodoro", { tick: 1 });
    pushLocal("com.example.pomodoro:leaf:tab-if", { tick: 2 });
    pushLocal("com.example.pomodoro:state", { tick: 3 });
    expect(fakeWindow.postMessage).toHaveBeenCalledWith(
      { kind: "basalt:event", name: "com.example.pomodoro:leaf:pomodoro", payload: { tick: 1 } },
      "*",
    );
    expect(fakeWindow.postMessage).toHaveBeenCalledWith(
      { kind: "basalt:event", name: "com.example.pomodoro:leaf:tab-if", payload: { tick: 2 } },
      "*",
    );
    expect(fakeWindow.postMessage).toHaveBeenCalledWith(
      { kind: "basalt:event", name: "com.example.pomodoro:state", payload: { tick: 3 } },
      "*",
    );

    // Iframe -> host emit.
    window.dispatchEvent(
      new MessageEvent("message", {
        source: fakeWindow as unknown as Window,
        data: { kind: "basalt:emit", name: "com.example.pomodoro:start", payload: "go" },
      }),
    );
    expect(emitted).toContainEqual({ name: "com.example.pomodoro:start", payload: "go" });

    // Keydown relay.
    const seenKeys: string[] = [];
    const onKey = (ev: Event) => seenKeys.push((ev as KeyboardEvent).key);
    window.addEventListener("keydown", onKey);
    window.dispatchEvent(
      new MessageEvent("message", {
        source: fakeWindow as unknown as Window,
        data: {
          kind: "basalt:keydown",
          event: { key: "k", code: "KeyK", ctrlKey: true, shiftKey: false, altKey: false, metaKey: false },
        },
      }),
    );
    window.removeEventListener("keydown", onKey);
    expect(seenKeys).toEqual(["k"]);

    // Fullscreen toggle collapses both splits.
    window.dispatchEvent(
      new MessageEvent("message", {
        source: fakeWindow as unknown as Window,
        data: { kind: "basalt:toggle-fullscreen" },
      }),
    );
    expect(leftSplit.collapse).toHaveBeenCalledOnce();
    expect(rightSplit.collapse).toHaveBeenCalledOnce();

    // Theme attribute change re-posts tokens.
    const callsBeforeTheme = fakeWindow.postMessage.mock.calls.length;
    document.documentElement.setAttribute("data-theme", "light");
    await Promise.resolve();
    expect(fakeWindow.postMessage.mock.calls.length).toBeGreaterThan(callsBeforeTheme);

    // Hide/show keeps the exact same iframe element mounted.
    view.onHide?.();
    view.onShow?.();
    expect(containerEl.querySelector("iframe")).toBe(frame);

    // Update uiDir updates src cleanly.
    view.updateState?.({ uiDir: "/vault/.basalt/plugins/pomodoro/ui-v2" });
    expect(frame?.getAttribute("src")).toContain("ui-v2");

    unmount(view, disposables);
    expect(listenerCount("com.example.pomodoro:leaf:pomodoro")).toBe(0);
    expect(listenerCount("com.example.pomodoro:leaf:tab-if")).toBe(0);
    expect(listenerCount("com.example.pomodoro:state")).toBe(0);
    expect(containerEl.querySelector("iframe")).toBeNull();
  });
});
