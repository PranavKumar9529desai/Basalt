import type {
  BasaltView,
  ViewMountContext,
  ViewStateProvider,
  ViewStateUpdateMeta,
} from "@workspace/app-api";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  clearActiveDrawing,
  setActiveDrawing,
} from "./lib/activeDrawing";
import { detectTheme } from "./lib/export";
import type { SceneSnapshot } from "./lib/scene";
import { createDrawingViewActions } from "./viewActions";
import {
  applyDrawingViewport,
  readDrawingDocEpoch,
  readDrawingPath,
  viewportFromDrawingViewState,
  type DrawingViewportState,
} from "./viewState";
import {
  mountDrawingActionBanner,
  mountDrawingConflictBanner,
  mountDrawingHeaderActions,
  type DrawingActionBannerHandle,
  type DrawingBannerHandle,
  type DrawingHeaderActionsHandle,
} from "./drawingChrome";
import {
  mountExcalidraw,
  type ExcalidrawMountHandle,
} from "./excalidrawMount";
import type {
  DrawingViewMode,
  ExcalidrawSceneData,
} from "./types";
import {
  DrawingDocumentSession,
  subscribeVaultExternalChanges,
} from "./viewDocument";
import type { DrawingNativeViewServices } from "./viewTypes";

export type { DrawingNativeViewServices } from "./viewTypes";

export function createNativeDrawingView(
  services: DrawingNativeViewServices = {},
): BasaltView {
  let destroyed = false;
  let visible = true;
  let mountedContainer: HTMLElement | null = null;
  let mountedCtx: ViewMountContext | null = null;
  let providerDisposable: { dispose(): void } | null = null;
  let path = "";
  let docEpoch = 0;
  let theme: "light" | "dark" = "dark";
  let themeObserver: MutationObserver | null = null;

  let rootEl: HTMLDivElement | null = null;
  let bannersEl: HTMLDivElement | null = null;
  let loadingEl: HTMLDivElement | null = null;
  let surfaceEl: HTMLDivElement | null = null;
  let rawEl: HTMLDivElement | null = null;
  let textarea: HTMLTextAreaElement | null = null;
  let session: DrawingDocumentSession | null = null;
  let excalidraw: ExcalidrawMountHandle | null = null;
  let headerActions: DrawingHeaderActionsHandle | null = null;
  let conflictBanner: DrawingBannerHandle | null = null;
  let actionBannerHandle: DrawingActionBannerHandle | null = null;
  let actionBannerState: { message: string; tone: "info" | "error" } | null =
    null;

  let viewMode: DrawingViewMode = "canvas";
  let loaded = false;
  let hasConflict = false;
  let currentRawMarkdown = "";
  let currentSceneEpoch = 0;
  let currentInitialData: Partial<ExcalidrawSceneData> | null = null;
  let activeApi: ExcalidrawImperativeAPI | null = null;
  let viewportDocKey = "";
  let restoredViewport: DrawingViewportState | null = null;

  const captureViewState = (): unknown => {
    const api = excalidraw?.getApi() ?? activeApi;
    const appState = api?.getAppState();
    if (!appState) return null;
    return {
      type: "drawing",
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
      zoom: appState.zoom.value,
    };
  };

  const ensureProvider = (ctx: ViewMountContext): void => {
    if (providerDisposable) return;
    const provider: ViewStateProvider = {
      getViewState: () => captureViewState(),
    };
    if (ctx.registerViewStateProvider) {
      providerDisposable = ctx.registerViewStateProvider(provider);
    } else if (ctx.app.viewStates?.register) {
      providerDisposable = ctx.app.viewStates.register(ctx.leaf.id, provider);
    }
  };

  const harvestCurrent = (ctx: ViewMountContext, targetPath: string): void => {
    if (!targetPath) return;
    try {
      ctx.app.viewStates?.harvestToPath?.(ctx.leaf.id, targetPath);
    } catch (error) {
      console.error("[drawing] failed to harvest view state:", error);
    }
  };

  const startThemeObserver = (): void => {
    if (themeObserver || typeof MutationObserver === "undefined") return;
    themeObserver = new MutationObserver(() => syncTheme(false));
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme-mode"],
    });
  };

  const stopThemeObserver = (): void => {
    themeObserver?.disconnect();
    themeObserver = null;
  };

  const syncTheme = (force: boolean): void => {
    const next = detectTheme();
    const changed = next !== theme;
    theme = next;
    if (excalidraw && (changed || force)) {
      excalidraw.update({
        initialData: currentInitialData,
        theme,
        sceneEpoch: currentSceneEpoch,
      });
    }
  };

  const syncModeUi = (): void => {
    if (loadingEl) loadingEl.hidden = loaded;
    if (!loaded) {
      if (surfaceEl) surfaceEl.hidden = true;
      if (rawEl) rawEl.hidden = true;
      if (headerActions) headerActions.element.hidden = true;
      return;
    }
    if (headerActions) headerActions.element.hidden = false;
    const canvasMode = viewMode === "canvas";
    if (surfaceEl) surfaceEl.hidden = !canvasMode;
    if (rawEl) rawEl.hidden = canvasMode;
    if (textarea && textarea.value !== currentRawMarkdown) {
      textarea.value = currentRawMarkdown;
    }
    headerActions?.update({ viewMode });
  };

  const syncBanners = (): void => {
    if (!bannersEl) return;
    if (hasConflict) {
      if (!conflictBanner) {
        conflictBanner = mountDrawingConflictBanner({
          onKeepMine: () => {
            void session?.resolveKeepMine().catch((error) => {
              console.error("Drawing keep-mine failed", error);
            });
          },
          onReload: () => {
            void session?.resolveReload().catch((error) => {
              console.error("Drawing reload failed", error);
            });
          },
        });
        bannersEl.appendChild(conflictBanner.element);
      }
    } else if (conflictBanner) {
      conflictBanner.destroy();
      conflictBanner = null;
    }
    if (actionBannerState) {
      if (!actionBannerHandle) {
        actionBannerHandle = mountDrawingActionBanner({
          message: actionBannerState.message,
          tone: actionBannerState.tone,
          onDismiss: () => {
            actionBannerState = null;
            syncBanners();
          },
        });
        bannersEl.appendChild(actionBannerHandle.element);
      } else {
        actionBannerHandle.update(actionBannerState);
      }
    } else if (actionBannerHandle) {
      actionBannerHandle.destroy();
      actionBannerHandle = null;
    }
  };

  const showActionError = (message: string): void => {
    actionBannerState = { message, tone: "error" };
    syncBanners();
    services.showNotice?.(message);
  };

  const handleApiReady = (api: ExcalidrawImperativeAPI): void => {
    activeApi = api;
    if (visible) setActiveDrawing(api);
  };

  const handleDocumentApplied = (applied: {
    readonly sceneData: SceneSnapshot;
    readonly rawMarkdown: string;
    readonly sceneEpoch: number;
  }): void => {
    currentRawMarkdown = applied.rawMarkdown;
    currentSceneEpoch = applied.sceneEpoch;
    currentInitialData = applyDrawingViewport(
      applied.sceneData,
      restoredViewport,
    );
    if (textarea && textarea.value !== applied.rawMarkdown) {
      textarea.value = applied.rawMarkdown;
    }
    loaded = true;
    if (!excalidraw && surfaceEl) {
      excalidraw = mountExcalidraw({
        containerEl: surfaceEl,
        initialData: currentInitialData,
        sourcePath: path,
        theme,
        sceneEpoch: applied.sceneEpoch,
        services,
        queries: mountedCtx?.app.endpoints?.queries,
        onChange: (elements, appState, files) =>
          session?.onSceneChange(elements, appState, files),
        onApiReady: handleApiReady,
      });
    } else {
      excalidraw?.update({
        initialData: currentInitialData,
        theme,
        sceneEpoch: applied.sceneEpoch,
      });
    }
    syncModeUi();
  };

  const actions = createDrawingViewActions({
    getScene: () => session?.getSceneData() ?? null,
    getSourcePath: () => path,
    getApi: () => excalidraw?.getApi() ?? null,
    findLinkTarget: services.findLinkTarget,
    showError: showActionError,
  });

  const handleTextareaInput = (): void => {
    if (!textarea) return;
    const next = textarea.value;
    currentRawMarkdown = next;
    session?.setRawMarkdown(next);
  };

  const captureViewportState = (): DrawingViewportState | null => {
    const api = excalidraw?.getApi() ?? activeApi;
    const appState = api?.getAppState();
    if (!appState) return null;
    return {
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
      zoom: { value: appState.zoom.value },
    };
  };

  const resetViewportForState = (
    state: unknown,
    preservedViewport?: DrawingViewportState | null,
  ): void => {
    const key = `${mountedCtx?.leaf.id ?? ""}:${path}:${docEpoch}`;
    if (viewportDocKey === key) return;
    viewportDocKey = key;
    restoredViewport =
      preservedViewport ?? viewportFromDrawingViewState(state);
  };

  const createContent = (
    containerEl: HTMLElement,
    ctx: ViewMountContext,
    state: unknown,
    preservedViewport?: DrawingViewportState | null,
  ): void => {
    const root = document.createElement("div");
    root.className =
      "relative flex flex-1 h-full w-full min-h-0 min-w-0 flex-col overflow-hidden bg-[var(--sat-surface-1)]";
    root.setAttribute("data-drawing-view", "");

    bannersEl = document.createElement("div");
    bannersEl.className = "flex shrink-0 flex-col";

    loadingEl = document.createElement("div");
    loadingEl.className =
      "flex h-full w-full items-center justify-center text-[var(--sat-text-muted)] sat-type-compact";
    loadingEl.textContent = "Loading drawing…";

    surfaceEl = document.createElement("div");
    surfaceEl.className =
      "relative min-h-0 w-full flex-1 overflow-hidden";
    surfaceEl.setAttribute("data-drawing-surface", "");
    surfaceEl.hidden = true;

    rawEl = document.createElement("div");
    rawEl.className =
      "relative min-h-0 w-full flex-1 overflow-auto p-4";
    rawEl.setAttribute("data-drawing-raw", "");
    rawEl.hidden = true;
    textarea = document.createElement("textarea");
    textarea.setAttribute("aria-label", "Raw Markdown editor");
    textarea.className =
      "w-full h-full min-h-[400px] p-4 font-mono sat-type-body leading-relaxed rounded-lg border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] text-[var(--sat-text-primary)] resize-none outline-hidden focus:ring-1 focus:ring-[var(--sat-control-focus-ring)]";
    textarea.spellcheck = false;
    textarea.addEventListener("input", handleTextareaInput);
    rawEl.appendChild(textarea);

    headerActions = mountDrawingHeaderActions({
      viewMode,
      onToggleViewMode: () => {
        void session?.toggleViewMode();
      },
      onExportSvg: () => {
        void actions.exportSvg();
      },
      onExportPng: () => {
        void actions.exportPng();
      },
      onZoomToFit: actions.zoomToFit,
      onLoadLibraryFromUrl: () => {
        void actions.loadLibraryFromUrl();
      },
    });
    headerActions.element.hidden = true;

    root.append(bannersEl, loadingEl, surfaceEl, rawEl, headerActions.element);
    containerEl.replaceChildren(root);
    rootEl = root;

    loaded = false;
    hasConflict = false;
    viewMode = "canvas";
    currentRawMarkdown = "";
    currentSceneEpoch = 0;
    currentInitialData = null;
    activeApi = null;
    conflictBanner = null;
    actionBannerHandle = null;
    actionBannerState = null;
    excalidraw = null;
    resetViewportForState(state, preservedViewport);

    session = new DrawingDocumentSession({
      path,
      leafId: ctx.leaf.id,
      authority: ctx.app.documentAuthority,
      queries: ctx.app.endpoints?.queries,
      subscribeExternal: (handler) =>
        subscribeVaultExternalChanges(ctx.app.events, handler),
      onDocumentApplied: handleDocumentApplied,
      onRawMarkdownChange: (markdown) => {
        currentRawMarkdown = markdown;
        if (textarea && textarea.value !== markdown) {
          textarea.value = markdown;
        }
      },
      onViewModeChange: (mode) => {
        viewMode = mode;
        syncModeUi();
      },
      onConflict: (conflict) => {
        hasConflict = conflict;
        syncBanners();
      },
      onLoadError: (error) => {
        console.error("Failed to load drawing document", error);
      },
    });
    syncModeUi();
    session.load();
  };

  const teardownContent = (): void => {
    if (activeApi) {
      clearActiveDrawing(activeApi);
      activeApi = null;
    }
    excalidraw?.dispose();
    excalidraw = null;
    session?.dispose();
    session = null;
    headerActions?.destroy();
    headerActions = null;
    conflictBanner?.destroy();
    conflictBanner = null;
    actionBannerHandle?.destroy();
    actionBannerHandle = null;
    actionBannerState = null;
    textarea?.removeEventListener("input", handleTextareaInput);
    if (rootEl) {
      rootEl.remove();
      rootEl = null;
    }
    bannersEl = null;
    loadingEl = null;
    surfaceEl = null;
    rawEl = null;
    textarea = null;
    loaded = false;
    hasConflict = false;
    viewMode = "canvas";
    currentRawMarkdown = "";
    currentSceneEpoch = 0;
    currentInitialData = null;
  };

  return {
    type: "drawing",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (destroyed) return;
      mountedContainer = containerEl;
      mountedCtx = ctx;
      path = readDrawingPath(ctx.leaf.state);
      docEpoch = readDrawingDocEpoch(ctx.leaf.state);
      visible = true;
      theme = detectTheme();
      ensureProvider(ctx);
      startThemeObserver();
      createContent(containerEl, ctx, ctx.leaf.state);
    },
    updateState(state: unknown, _meta?: ViewStateUpdateMeta): void {
      if (destroyed || !mountedContainer || !mountedCtx) return;
      const nextPath = readDrawingPath(state);
      const nextEpoch = readDrawingDocEpoch(state);
      if (nextPath === path && nextEpoch === docEpoch) return;
      const epochChanged = nextEpoch !== docEpoch;
      const preservedViewport =
        !epochChanged && nextPath !== path ? captureViewportState() : undefined;
      if (epochChanged) {
        harvestCurrent(mountedCtx, path);
        providerDisposable?.dispose();
        providerDisposable = null;
      }
      teardownContent();
      path = nextPath;
      docEpoch = nextEpoch;
      if (epochChanged) ensureProvider(mountedCtx);
      createContent(mountedContainer, mountedCtx, state, preservedViewport);
    },
    onShow(): void {
      if (destroyed) return;
      visible = true;
      if (activeApi) setActiveDrawing(activeApi);
      startThemeObserver();
      syncTheme(true);
    },
    onHide(): void {
      if (destroyed) return;
      visible = false;
      if (activeApi) clearActiveDrawing(activeApi);
      stopThemeObserver();
    },
    getViewState(): unknown {
      return captureViewState();
    },
    dispose(): void {
      if (destroyed) return;
      destroyed = true;
      visible = false;
      if (mountedCtx && path) harvestCurrent(mountedCtx, path);
      if (activeApi) clearActiveDrawing(activeApi);
      stopThemeObserver();
      teardownContent();
      providerDisposable?.dispose();
      providerDisposable = null;
      mountedContainer = null;
      mountedCtx = null;
    },
  };
}
