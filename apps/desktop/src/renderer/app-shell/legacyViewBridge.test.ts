// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import {
  EventBus,
  ViewStateRegistry,
  type AppHub,
  type ResolvedViewDescriptor,
  type ViewMountContext,
  type WorkspaceLeafHandle,
} from "@workspace/app-api";
import { DisposableStore } from "@workspace/utils/pure";
import { registerBuiltinViews } from "./registrations";
import {
  createLegacyBasaltView,
  createLegacyViewAdapter,
  createLegacyViewFactory,
  getLegacyViewAllowlist,
  getLegacyViewDeletionLedger,
  isAllowlistedLegacyView,
  type LegacyViewRenderPort,
} from "./legacyViewBridge";

function createTestContext(leafId: string, state: Record<string, unknown> = {}): ViewMountContext {
  const leaf = {
    id: leafId,
    viewType: "markdown",
    state,
    contentEl: document.createElement("div"),
    pinned: false,
    getViewState: () => ({ type: "markdown", state }),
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
    getTitle: () => "Test",
  } as WorkspaceLeafHandle;
  const app = {
    events: new EventBus(),
    viewStates: new ViewStateRegistry(),
  } as unknown as AppHub;
  return {
    app,
    leaf,
    disposables: new DisposableStore(),
  };
}

function createRecordingPort() {
  const calls: Array<Record<string, unknown>> = [];
  const port: LegacyViewRenderPort = {
    mount(containerEl, descriptor, ctx, state) {
      calls.push({ op: "mount", type: descriptor.type, leafId: ctx.leaf.id, state, containerEl });
    },
    update(_containerEl, descriptor, ctx, state, meta) {
      calls.push({ op: "update", type: descriptor.type, leafId: ctx.leaf.id, state, meta });
    },
    setVisible(_containerEl, visible) {
      calls.push({ op: "visible", visible });
    },
    unmount(_containerEl, leafId) {
      calls.push({ op: "unmount", leafId });
    },
  };
  return { port, calls };
}

describe("LegacyViewBridge allowlist", () => {
  it("covers every built-in view registered during Stage 2", () => {
    const registered: string[] = [];
    registerBuiltinViews((descriptor) => {
      registered.push(descriptor.type);
    });

    const allowlist = getLegacyViewAllowlist();
    for (const type of registered) {
      expect(allowlist.has(type), `missing allowlist entry for ${type}`).toBe(
        true,
      );
      expect(isAllowlistedLegacyView(type)).toBe(true);
    }
  });

  it("allows plugin-contributed views carrying pluginId and rejects unknown views", () => {
    expect(isAllowlistedLegacyView("unlisted-view")).toBe(false);
    expect(
      isAllowlistedLegacyView("plugin-custom-view", { pluginId: "my-plugin" }),
    ).toBe(true);
  });

  it("records a deletion stage and target for every ledger entry", () => {
    const ledger = getLegacyViewDeletionLedger();
    expect(ledger.length).toBeGreaterThan(0);
    for (const entry of ledger) {
      expect(["stage-3", "stage-4"]).toContain(entry.stage);
      expect(["native-basalt-view", "vendor-island", "dev-only"]).toContain(
        entry.target,
      );
    }
  });
});

describe("LegacyViewBridge adapter", () => {
  const markdownDescriptor: ResolvedViewDescriptor = {
    type: "markdown",
    name: "Markdown",
    title: "Markdown",
    navigation: true,
    component: () => null,
  };

  it("forwards native BasaltView lifecycle calls through the render port", () => {
    const { port, calls } = createRecordingPort();
    const ctx = createTestContext("leaf-1", { path: "a.md" });
    const containerEl = ctx.leaf.contentEl;
    const view = createLegacyBasaltView(markdownDescriptor, port);

    view.mount(containerEl, ctx);
    expect(containerEl.dataset.legacyViewBridge).toBe("true");
    expect(containerEl.dataset.viewType).toBe("markdown");

    view.onShow?.();
    expect(containerEl.dataset.viewVisible).toBe("true");

    view.updateState?.({ path: "b.md" }, { isNavigation: true, navigationVersion: 2 });
    expect(view.getViewState?.()).toEqual({ type: "markdown", state: { path: "a.md" } });

    view.onHide?.();
    expect(containerEl.dataset.viewVisible).toBe("false");

    view.dispose();
    view.dispose();
    expect(containerEl.dataset.legacyViewBridge).toBeUndefined();
    expect(containerEl.dataset.viewVisible).toBeUndefined();

    expect(calls.map((c) => c.op)).toEqual([
      "mount",
      "visible",
      "update",
      "visible",
      "unmount",
    ]);
    expect(calls[2]?.meta).toEqual({ isNavigation: true, navigationVersion: 2 });
    expect(calls[4]?.leafId).toBe("leaf-1");
  });

  it("rejects non-allowlisted legacy descriptors and adapts allowlisted plugin views", () => {
    const { port } = createRecordingPort();
    const adapter = createLegacyViewAdapter(port);

    const unlisted: ResolvedViewDescriptor = {
      type: "unlisted-custom",
      name: "Unlisted",
      title: "Unlisted",
      navigation: true,
      component: () => null,
    };
    expect(adapter(unlisted, createTestContext("leaf-x"))).toBeNull();
    expect(() => createLegacyBasaltView(unlisted, port)).toThrow(
      /Legacy view not allowlisted/,
    );

    const pluginView: ResolvedViewDescriptor = {
      type: "plugin-custom",
      name: "Plugin Custom",
      title: "Plugin Custom",
      navigation: true,
      pluginId: "com.example.plugin",
      component: () => null,
    };
    const factory = createLegacyViewFactory(pluginView, port);
    const adapted = adapter(pluginView, createTestContext("leaf-p"));
    expect(adapted?.type).toBe("plugin-custom");
    expect(factory(createTestContext("leaf-p2")).type).toBe("plugin-custom");
  });
});
