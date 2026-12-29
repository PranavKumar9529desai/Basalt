// @vitest-environment jsdom
import { act, createElement, useEffect, useState, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DocumentAuthority,
  EventBus,
  ViewStateRegistry,
  type AppHub,
  type ViewMountContext,
  type WorkspaceLeafHandle,
} from "@workspace/app-api";
import { DisposableStore } from "@workspace/utils/pure";
import {
  VENDOR_AGENT_COVERAGE_LIMITS,
  type VendorViewContext,
  type VendorViewProps,
} from "../shared/components/VendorViewProps";
import { OverlayHost } from "./overlayHost";
import { createVendorEscapeRoot, type VendorEscapeRoot } from "./vendorEscapeRoot";
import {
  createCanvasVendorView,
  createDrawingVendorView,
  createVendorViewDescriptors,
} from "./vendorViews";

function makeFakeLeaf(
  id: string,
  viewType: "drawing",
  path: string,
  contentEl: HTMLElement,
): WorkspaceLeafHandle {
  return {
    id,
    viewType,
    state: { path, title: path, docEpoch: 1 },
    contentEl,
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

function makeFakeApp(): AppHub {
  const events = new EventBus();
  const documentAuthority = new DocumentAuthority();
  const viewStates = new ViewStateRegistry();
  return {
    events,
    documentAuthority,
    viewStates,
    endpoints: { queries: {} } as AppHub["endpoints"],
  } as unknown as AppHub;
}

function makeMountCtx(
  app: AppHub,
  leaf: WorkspaceLeafHandle,
  disposables: DisposableStore,
): ViewMountContext {
  return { app, leaf, disposables };
}

async function flushAsync() {
  await act(async () => {
    for (let i = 0; i < 6; i += 1) {
      await Promise.resolve();
    }
  });
}

describe("vendor quarantine (T33)", () => {
  let escapeContainer: HTMLDivElement;
  let overlayContainer: HTMLDivElement;
  let paneA: HTMLDivElement;
  let paneB: HTMLDivElement;
  let leafAContainer: HTMLDivElement;
  let leafBContainer: HTMLDivElement;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
      true;
    escapeContainer = document.createElement("div");
    overlayContainer = document.createElement("div");
    paneA = document.createElement("div");
    paneA.className = "workspace-leaf";
    paneB = document.createElement("div");
    paneB.className = "workspace-leaf";
    leafAContainer = document.createElement("div");
    leafBContainer = document.createElement("div");
    paneA.appendChild(leafAContainer);
    paneB.appendChild(leafBContainer);
    document.body.append(escapeContainer, overlayContainer, paneA, paneB);
  });

  afterEach(() => {
    escapeContainer.remove();
    overlayContainer.remove();
    paneA.remove();
    paneB.remove();
  });

  it("describes canvas and drawing and loads the drawing island lazily only when mounted", async () => {
    let escapeLoads = 0;
    let drawingLoads = 0;

    const getEscapeRoot = async () => {
      escapeLoads += 1;
      return createVendorEscapeRoot({
        rootEl: escapeContainer,
        overlayEl: overlayContainer,
      });
    };
    const loadDrawing = async () => {
      drawingLoads += 1;
      return (() => createElement("div", { "data-island": "drawing" })) as ComponentType<VendorViewProps>;
    };

    const descriptors = createVendorViewDescriptors({
      getEscapeRoot,
      loadDrawing,
    });
    expect(descriptors.map((d) => d.type)).toEqual(["canvas", "drawing"]);
    expect(typeof descriptors[0]?.createView).toBe("function");
    expect(typeof descriptors[1]?.createView).toBe("function");
    expect(escapeLoads).toBe(0);
    expect(drawingLoads).toBe(0);

    const app = makeFakeApp();
    const disposables = new DisposableStore();
    const leaf = makeFakeLeaf("d1", "drawing", "a.excalidraw.md", leafAContainer);
    const view = createDrawingVendorView({ getEscapeRoot, loadDrawing });
    expect(escapeLoads).toBe(0);
    expect(drawingLoads).toBe(0);

    view.mount(leafAContainer, makeMountCtx(app, leaf, disposables));
    await flushAsync();
    expect(escapeLoads).toBe(1);
    expect(drawingLoads).toBe(1);
    view.dispose();
    disposables.dispose();
  });

  it("creates a native canvas view lazily without touching the vendor escape root", () => {
    const getEscapeRoot = vi.fn(async () =>
      createVendorEscapeRoot({
        rootEl: escapeContainer,
        overlayEl: overlayContainer,
      }),
    );
    const view = createCanvasVendorView({ getEscapeRoot });
    expect(view.type).toBe("canvas");
    expect(getEscapeRoot).not.toHaveBeenCalled();
    view.dispose();
  });

  it("preserves scene state and hostEl identity across reparent, hide, reopen, and two open leaves inside one shared React root", async () => {
    let rootCreationCount = 0;
    const sharedRoot: VendorEscapeRoot = createVendorEscapeRoot({
      rootEl: escapeContainer,
      overlayEl: overlayContainer,
      createRoot: (el): Root => {
        rootCreationCount += 1;
        return createRoot(el);
      },
    });

    const mountCounts = new Map<string, number>();
    const injectedContexts = new Map<string, VendorViewContext | undefined>();
    const sceneCounters = new Map<string, () => void>();
    const overlayToggles = new Map<string, (open: boolean) => void>();

    function StatefulIsland(props: VendorViewProps) {
      const { leafId, tab, viewContext, overlayHostEl, isVisible, onOverlayStateChange } = props;
      const [count, setCount] = useState(0);
      const [bannerOpen, setBannerOpen] = useState(true);
      injectedContexts.set(leafId, viewContext);

      useEffect(() => {
        mountCounts.set(leafId, (mountCounts.get(leafId) ?? 0) + 1);
        sceneCounters.set(leafId, () => setCount((c) => c + 1));
        overlayToggles.set(leafId, (open) => setBannerOpen(open));
      }, [leafId]);

      useEffect(() => {
        onOverlayStateChange?.("conflict-banner", bannerOpen && isVisible !== false);
      }, [bannerOpen, isVisible, onOverlayStateChange]);

      const banner =
        isVisible !== false && bannerOpen && overlayHostEl
          ? createPortal(
              createElement(
                "div",
                {
                  "data-test-banner": leafId,
                  "data-vendor-overlay-layer": "banner",
                },
                `${tab.path} banner`,
              ),
              overlayHostEl,
              `${leafId}:banner`,
            )
          : null;

      return createElement(
        "div",
        {
          "data-test-island": leafId,
          "data-test-count": String(count),
          "data-test-path": tab.path,
        },
        banner,
      );
    }

    const app = makeFakeApp();
    const overlayHost = new OverlayHost(overlayContainer);
    const disposablesA = new DisposableStore();
    const disposablesB = new DisposableStore();
    const hostServices = {
      searchNotes: vi.fn(async () => [{ id: "n.md", title: "Note" }]),
      listAssets: vi.fn(async () => [{ id: "p.png", title: "Pic" }]),
      openNote: vi.fn(async () => "n.md"),
      readPasteImage: vi.fn(async () => null),
    };

    const viewA = createDrawingVendorView({
      getEscapeRoot: async () => sharedRoot,
      loadDrawing: async () => StatefulIsland,
      overlayHost,
      hostServices,
    });
    const viewB = createDrawingVendorView({
      getEscapeRoot: async () => sharedRoot,
      loadDrawing: async () => StatefulIsland,
      overlayHost,
      hostServices,
    });

    const leafA = makeFakeLeaf("leaf-a", "drawing", "one.excalidraw.md", leafAContainer);
    const leafB = makeFakeLeaf("leaf-b", "drawing", "two.excalidraw.md", leafBContainer);

    viewA.mount(leafAContainer, makeMountCtx(app, leafA, disposablesA));
    viewB.mount(leafBContainer, makeMountCtx(app, leafB, disposablesB));
    await flushAsync();

    // Exactly one shared React root hosts both leaves.
    expect(rootCreationCount).toBe(1);
    expect(sharedRoot.getMountedLeafIds()).toEqual(["leaf-a", "leaf-b"]);
    expect(mountCounts.get("leaf-a")).toBe(1);
    expect(mountCounts.get("leaf-b")).toBe(1);

    // Injected view context supplies app-api services without ViewServices.
    expect(injectedContexts.get("leaf-a")?.documentAuthority).toBe(
      app.documentAuthority,
    );
    expect(injectedContexts.get("leaf-a")?.viewStates).toBe(app.viewStates);
    expect(injectedContexts.get("leaf-a")?.searchNotes).toBe(
      hostServices.searchNotes,
    );
    expect(injectedContexts.get("leaf-b")?.readPasteImage).toBe(
      hostServices.readPasteImage,
    );

    // Overlays live in host overlay layer outside `.workspace-leaf` containment.
    const bannerA = overlayContainer.querySelector('[data-test-banner="leaf-a"]');
    const bannerB = overlayContainer.querySelector('[data-test-banner="leaf-b"]');
    expect(bannerA).toBeTruthy();
    expect(bannerB).toBeTruthy();
    expect(paneA.contains(bannerA)).toBe(false);
    expect(paneB.contains(bannerB)).toBe(false);
    expect(overlayHost.getOverlays().map((o) => o.id)).toEqual([
      "vendor:leaf-a:conflict-banner",
      "vendor:leaf-b:conflict-banner",
    ]);

    // Mutate independent scene state on both leaves.
    act(() => {
      sceneCounters.get("leaf-a")?.();
      sceneCounters.get("leaf-a")?.();
      sceneCounters.get("leaf-b")?.();
    });
    const hostElA = sharedRoot.getLeafHostEl("leaf-a");
    expect(hostElA?.querySelector('[data-test-island="leaf-a"]')?.getAttribute("data-test-count")).toBe("2");
    expect(sharedRoot.getLeafHostEl("leaf-b")?.querySelector('[data-test-island="leaf-b"]')?.getAttribute("data-test-count")).toBe("1");

    // Reparent Leaf A into Pane B: same hostEl, zero remount, scene preserved.
    const targetPaneB = document.createElement("div");
    paneB.appendChild(targetPaneB);
    act(() => {
      viewA.mount(targetPaneB, makeMountCtx(app, leafA, disposablesA));
    });
    await flushAsync();
    expect(sharedRoot.getLeafHostEl("leaf-a")).toBe(hostElA);
    expect(targetPaneB.contains(hostElA)).toBe(true);
    expect(mountCounts.get("leaf-a")).toBe(1);
    expect(hostElA?.querySelector('[data-test-island="leaf-a"]')?.getAttribute("data-test-count")).toBe("2");

    // Hide Leaf A: stays mounted, state intact, host overlay suppressed; Leaf B unaffected.
    act(() => {
      viewA.onHide?.();
    });
    await flushAsync();
    expect(hostElA?.hidden).toBe(true);
    expect(mountCounts.get("leaf-a")).toBe(1);
    expect(overlayContainer.querySelector('[data-test-banner="leaf-a"]')).toBeNull();
    expect(overlayContainer.querySelector('[data-test-banner="leaf-b"]')).toBeTruthy();
    expect(overlayHost.getOverlays().map((o) => o.id)).toEqual([
      "vendor:leaf-b:conflict-banner",
    ]);

    // Reopen (show) Leaf A: same instance, state preserved, overlay restored.
    act(() => {
      viewA.onShow?.();
    });
    await flushAsync();
    expect(hostElA?.hidden).toBe(false);
    expect(mountCounts.get("leaf-a")).toBe(1);
    expect(hostElA?.querySelector('[data-test-island="leaf-a"]')?.getAttribute("data-test-count")).toBe("2");
    expect(overlayContainer.querySelector('[data-test-banner="leaf-a"]')).toBeTruthy();

    // Closing Leaf A disposes only Leaf A; Leaf B keeps running.
    act(() => {
      viewA.dispose();
    });
    await flushAsync();
    expect(sharedRoot.getMountedLeafIds()).toEqual(["leaf-b"]);
    expect(overlayContainer.querySelector('[data-test-banner="leaf-a"]')).toBeNull();
    expect(overlayContainer.querySelector('[data-test-banner="leaf-b"]')).toBeTruthy();
    expect(sharedRoot.getLeafHostEl("leaf-b")?.querySelector('[data-test-island="leaf-b"]')?.getAttribute("data-test-count")).toBe("1");

    // Vault switch reset clears remaining host overlays.
    overlayHost.resetForVaultSwitch();
    expect(overlayHost.getOverlays()).toHaveLength(0);

    // Toggle cleanup for Leaf B and dispose.
    act(() => {
      overlayToggles.get("leaf-b")?.(false);
      viewB.dispose();
    });
    await flushAsync();
    expect(sharedRoot.getMountedLeafIds()).toEqual([]);

    sharedRoot.dispose();
    overlayHost.dispose();
    disposablesA.dispose();
    disposablesB.dispose();
  });

  it("ignores stale lazy resolve when disposed before mount completes", async () => {
    let resolveComponent!: (c: ComponentType<VendorViewProps>) => void;
    const deferredComponent = new Promise<ComponentType<VendorViewProps>>(
      (resolve) => {
        resolveComponent = resolve;
      },
    );
    const sharedRoot = createVendorEscapeRoot({
      rootEl: escapeContainer,
      overlayEl: overlayContainer,
    });
    const app = makeFakeApp();
    const disposables = new DisposableStore();
    const leaf = makeFakeLeaf("stale-1", "drawing", "stale.excalidraw.md", leafAContainer);

    const view = createDrawingVendorView({
      getEscapeRoot: async () => sharedRoot,
      loadDrawing: () => deferredComponent,
    });
    view.mount(leafAContainer, makeMountCtx(app, leaf, disposables));
    view.dispose();

    resolveComponent(() => createElement("div", { "data-stale": "true" }));
    await flushAsync();
    expect(sharedRoot.getMountedLeafIds()).toEqual([]);
    expect(leafAContainer.children.length).toBe(0);

    sharedRoot.dispose();
    disposables.dispose();
  });

  it("isolates a throwing vendor leaf behind a per-leaf error fallback", async () => {
    const sharedRoot = createVendorEscapeRoot({
      rootEl: escapeContainer,
      overlayEl: overlayContainer,
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    function ThrowingIsland(): never {
      throw new Error("drawing render exploded");
    }
    function HealthyIsland(props: VendorViewProps) {
      return createElement("div", {
        "data-healthy-island": props.leafId,
        "data-healthy-path": props.tab.path,
      });
    }
    const app = makeFakeApp();
    const disposablesA = new DisposableStore();
    const disposablesB = new DisposableStore();
    const leafA = makeFakeLeaf("bad-leaf", "drawing", "bad.excalidraw.md", leafAContainer);
    const leafB = makeFakeLeaf("good-leaf", "drawing", "good.excalidraw.md", leafBContainer);
    const viewA = createDrawingVendorView({
      getEscapeRoot: async () => sharedRoot,
      loadDrawing: async () => ThrowingIsland as unknown as ComponentType<VendorViewProps>,
    });
    const viewB = createDrawingVendorView({
      getEscapeRoot: async () => sharedRoot,
      loadDrawing: async () => HealthyIsland,
    });

    viewA.mount(leafAContainer, makeMountCtx(app, leafA, disposablesA));
    viewB.mount(leafBContainer, makeMountCtx(app, leafB, disposablesB));
    try {
      await flushAsync();

      expect(sharedRoot.getMountedLeafIds()).toEqual(["bad-leaf", "good-leaf"]);
      expect(
        sharedRoot
          .getLeafHostEl("bad-leaf")
          ?.querySelector('[data-vendor-leaf-error="bad-leaf"]')
          ?.textContent,
      ).toContain("drawing render exploded");
      expect(
        sharedRoot
          .getLeafHostEl("good-leaf")
          ?.querySelector('[data-healthy-island="good-leaf"]')
          ?.getAttribute("data-healthy-path"),
      ).toBe("good.excalidraw.md");
      expect(errorSpy).toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
      viewA.dispose();
      viewB.dispose();
      await flushAsync();
      sharedRoot.dispose();
      disposablesA.dispose();
      disposablesB.dispose();
    }
  });

  it("does not restore focus when hiding or disposing a leaf clears its overlays", async () => {
    const trigger = document.createElement("button");
    trigger.textContent = "previous focus";
    const other = document.createElement("input");
    document.body.append(trigger, other);
    trigger.focus();

    const sharedRoot = createVendorEscapeRoot({
      rootEl: escapeContainer,
      overlayEl: overlayContainer,
    });
    const overlayHost = new OverlayHost(overlayContainer);
    function OverlayIsland(props: VendorViewProps) {
      const { leafId, isVisible, onOverlayStateChange } = props;
      useEffect(() => {
        onOverlayStateChange?.("conflict-banner", isVisible !== false);
      }, [isVisible, onOverlayStateChange]);
      return createElement("div", { "data-overlay-island": leafId });
    }
    const app = makeFakeApp();
    const disposables = new DisposableStore();
    const leaf = makeFakeLeaf("focus-leaf", "drawing", "focus.excalidraw.md", leafAContainer);
    const view = createDrawingVendorView({
      getEscapeRoot: async () => sharedRoot,
      loadDrawing: async () => OverlayIsland,
      overlayHost,
    });

    try {
      view.mount(leafAContainer, makeMountCtx(app, leaf, disposables));
      await flushAsync();
      expect(overlayHost.getOverlays().map((entry) => entry.id)).toEqual([
        "vendor:focus-leaf:conflict-banner",
      ]);

      other.focus();
      act(() => {
        view.onHide?.();
      });
      await flushAsync();
      expect(overlayHost.getOverlays()).toEqual([]);
      expect(document.activeElement).toBe(other);

      act(() => {
        view.onShow?.();
      });
      await flushAsync();
      expect(overlayHost.getOverlays().map((entry) => entry.id)).toEqual([
        "vendor:focus-leaf:conflict-banner",
      ]);

      other.focus();
      act(() => {
        view.dispose();
      });
      await flushAsync();
      expect(overlayHost.getOverlays()).toEqual([]);
      expect(document.activeElement).toBe(other);
    } finally {
      view.dispose();
      sharedRoot.dispose();
      overlayHost.dispose();
      disposables.dispose();
      trigger.remove();
      other.remove();
    }
  });

  it("documents agent coverage limits for the drawing vendor island", () => {
    expect(VENDOR_AGENT_COVERAGE_LIMITS.map((entry) => entry.viewType)).toEqual([
      "drawing",
    ]);
    for (const entry of VENDOR_AGENT_COVERAGE_LIMITS) {
      expect(entry.coveredSurfaces.length).toBeGreaterThan(0);
      expect(entry.uncoveredInternals.length).toBeGreaterThan(0);
      expect(entry.reason.length).toBeGreaterThan(0);
    }
  });
});
