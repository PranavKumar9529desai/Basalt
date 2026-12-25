/**
 * Native imperative WebGL graph `BasaltView` (ADR-0148, ADR-0151).
 * Owns the toolbar, lazy settings overlay, context menu, hover excerpt tooltip,
 * loading/error states, view-state persistence, visibility suspension, and
 * graph-session registration without React or Zustand.
 */
import type {
  BasaltView,
  GraphSessionServiceLike,
  ViewMountContext,
} from "@workspace/app-api";
import { expectSuccess } from "@workspace/platform";
import {
  DisposableStore,
  effect,
  RunOnceScheduler,
  type LeafMode,
} from "@workspace/utils/pure";
import {
  createGraphEngine,
  type GraphEngineController,
  type NativeGraphEngineOptions,
} from "../hooks/use-graph-engine/engine";
import { MIN_SCALE } from "../lib/geometry";
import {
  createGraphLeafState,
  type GraphControlsData,
  type GraphLeafStateController,
  type GraphLeafViewState,
} from "../store/graphLeafState";
import {
  mountGraphControls,
  type NativeGraphControls,
} from "./graphControlsPanel";
import {
  mountGraphNodeMenu,
  type NativeGraphContextMenu,
} from "./graphNodeMenu";
import { createGraphViewDom, type GraphViewDom } from "./graphViewDom";

export interface GraphLinkTarget {
  readonly type?: string;
  readonly path: string;
}

export interface GraphViewOptions {
  readonly graphSessions?: GraphSessionServiceLike;
  readonly openNote?: (
    path: string,
    options?: { mode?: LeafMode },
  ) => void | Promise<unknown>;
  readonly findLinkTarget?: (path: string) => GraphLinkTarget | null | undefined;
  readonly revealFolder?: (path: string) => void;
  readonly getActiveNote?: () => { path: string } | null | undefined;
  readonly onActiveNoteChanged?: (
    cb: (note: { path: string } | null) => void,
  ) => () => void;
  readonly onVaultLinksChanged?: (cb: () => void) => () => void;
  readonly onIndexingSettled?: (cb: () => void) => () => void;
  readonly scheduleWorkspaceSave?: () => void;
  readonly openFile?: (path: string) => Promise<string>;
  /** Test seam for substituting the WebGL engine controller. */
  readonly createEngine?: (
    options: NativeGraphEngineOptions,
  ) => GraphEngineController;
}

type PersistedGraphInput = Partial<GraphControlsData> & {
  camera?: { scale: number; ox: number; oy: number };
};

function extractInitialViewState(raw: unknown): PersistedGraphInput | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  if ((raw as { type?: unknown }).type !== "graph") return undefined;
  return raw as PersistedGraphInput;
}

function resolveGraphSessions(
  ctx: ViewMountContext,
  options: GraphViewOptions,
): GraphSessionServiceLike | undefined {
  if (options.graphSessions) return options.graphSessions;
  return (ctx.app as { graphSessions?: GraphSessionServiceLike }).graphSessions;
}

function applyRestoredCamera(
  engine: GraphEngineController | null,
  cam: { scale: number; ox: number; oy: number } | undefined,
): void {
  if (
    !engine ||
    !cam ||
    !Number.isFinite(cam.scale) ||
    cam.scale <= MIN_SCALE * 1.5 ||
    !Number.isFinite(cam.ox) ||
    !Number.isFinite(cam.oy)
  ) {
    return;
  }
  engine.viewRef.current = { scale: cam.scale, ox: cam.ox, oy: cam.oy, placed: true };
  engine.syncCamera();
}

function shouldRebuildForChange(
  next: GraphControlsData,
  prev: GraphControlsData,
): boolean {
  return (
    next.query !== prev.query ||
    next.showOrphans !== prev.showOrphans ||
    next.showTags !== prev.showTags ||
    next.showFolders !== prev.showFolders ||
    next.showAttach !== prev.showAttach ||
    next.hideUnresolved !== prev.hideUnresolved ||
    next.local !== prev.local ||
    next.localDepth !== prev.localDepth ||
    next.localRoot !== prev.localRoot ||
    next.localForelinks !== prev.localForelinks ||
    next.localBacklinks !== prev.localBacklinks ||
    next.localInterlinks !== prev.localInterlinks ||
    next.layoutMode !== prev.layoutMode
  );
}

function shouldRefreshDisplayForChange(
  next: GraphControlsData,
  prev: GraphControlsData,
): boolean {
  return (
    next.nodeSizeMult !== prev.nodeSizeMult ||
    next.lineSizeMult !== prev.lineSizeMult ||
    next.showArrows !== prev.showArrows ||
    next.textFadeMult !== prev.textFadeMult ||
    next.overviewLandmarks !== prev.overviewLandmarks ||
    next.labelHalo !== prev.labelHalo
  );
}

export function createGraphView(options: GraphViewOptions = {}): BasaltView {
  let mountDisposables: DisposableStore | null = null;
  let state: GraphLeafStateController | null = null;
  let engine: GraphEngineController | null = null;
  let dom: GraphViewDom | null = null;
  let controlsPanel: NativeGraphControls | null = null;
  let contextMenu: NativeGraphContextMenu | null = null;
  let activeNoteUnsub: (() => void) | null = null;
  let rebuildScheduler: RunOnceScheduler | null = null;
  let visible = true;
  let activeNotePath: string | null = null;
  let disposed = false;

  const captureViewState = (): GraphLeafViewState | undefined => {
    if (!state) return undefined;
    const base = state.toViewState();
    const view = engine?.viewRef.current;
    return view?.placed
      ? { ...base, camera: { scale: view.scale, ox: view.ox, oy: view.oy } }
      : base;
  };

  const syncActiveNoteSub = (): void => {
    activeNoteUnsub?.();
    activeNoteUnsub = null;
    if (options.getActiveNote) {
      activeNotePath = options.getActiveNote()?.path ?? null;
    }
    if (!visible || disposed || !options.onActiveNoteChanged) return;
    activeNoteUnsub = options.onActiveNoteChanged((note) => {
      const next = note?.path ?? null;
      if (next === activeNotePath) return;
      activeNotePath = next;
      if (state?.getState().local && activeNotePath) {
        rebuildScheduler?.schedule();
      }
    });
  };

  const applyVisibility = (nextVisible: boolean): void => {
    if (disposed || nextVisible === visible) return;
    visible = nextVisible;
    engine?.setVisible(nextVisible);
    syncActiveNoteSub();
  };

  const teardownControls = (): void => {
    controlsPanel?.destroy();
    controlsPanel = null;
  };

  const syncControlsPanel = (
    open: boolean,
    hostEl: HTMLElement,
    currentState: GraphLeafStateController,
    currentEngine: GraphEngineController,
  ): void => {
    if (open && !controlsPanel) {
      controlsPanel = mountGraphControls({
        state: currentState,
        onAnimate: () => currentEngine.startRadialProgression(),
      });
      hostEl.appendChild(controlsPanel.element);
    } else if (!open && controlsPanel) {
      teardownControls();
    }
  };

  return {
    type: "graph",
    mount(containerEl: HTMLElement, ctx: ViewMountContext): void {
      if (disposed) return;
      mountDisposables = new DisposableStore();
      visible = ctx.leaf.isVisible?.() ?? true;

      const initialViewState = extractInitialViewState(
        ctx.leaf.getViewState?.() ?? ctx.leaf.state,
      );
      const leafState = createGraphLeafState(initialViewState);
      state = leafState;
      activeNotePath = options.getActiveNote?.()?.path ?? null;

      let currentEngine!: GraphEngineController;
      const viewDom = createGraphViewDom({
        onToggleSettings: () => {
          leafState.setControlsOpen(!leafState.getState().controlsOpen);
        },
        onStartRipple: () => currentEngine.startRadialProgression(),
        onReset: () => {
          currentEngine.stopProgression();
          leafState.resetControls();
          currentEngine.rebuild();
          currentEngine.refit();
        },
        onRetry: () => {
          currentEngine.retry();
        },
      });
      dom = viewDom;
      viewDom.rippleBtn.element.hidden = leafState.getState().local;
      containerEl.replaceChildren(viewDom.root);

      const openNoteRef = {
        current: (path: string, mode: LeafMode = "current") => {
          const target = options.findLinkTarget?.(path);
          if (target?.type === "folder") {
            options.revealFolder?.(target.path);
          } else {
            void options.openNote?.(target?.path ?? path, { mode });
          }
        },
      };

      const controlsRef = {
        current: { ...leafState.getState(), activeNotePath },
      };

      const graphSessions = resolveGraphSessions(ctx, options);
      const engineFactory = options.createEngine ?? createGraphEngine;
      currentEngine = engineFactory({
        glCanvas: viewDom.glCanvas,
        labelCanvas: viewDom.labelCanvas,
        wrapEl: viewDom.wrapEl,
        controls: controlsRef,
        openNoteRef,
        setQuery: (q) => leafState.setQuery(q),
        openFile:
          options.openFile ??
          ((path: string) =>
            ctx.app.endpoints.queries.open_note({ path }).then(expectSuccess)),
        vaultPath: ctx.app.vault.vaultPath ?? "",
        leafId: ctx.leaf.id,
        graphSessions,
        initialVisible: visible,
        onFileChanged:
          options.onVaultLinksChanged ??
          ((cb) => ctx.app.events.on("vault:links-changed", () => cb())),
        onIndexingSettled:
          options.onIndexingSettled ??
          ((cb) => ctx.app.events.on("vault:indexing-complete", () => cb())),
      });
      engine = currentEngine;

      const menuHost = mountGraphNodeMenu(viewDom.wrapEl, {
        onOpen: (full) => {
          const path = currentEngine.pathsRef.current[full];
          if (path) openNoteRef.current(path);
          currentEngine.closeMenu();
        },
        onOpenInNewTab: (full) => {
          if (currentEngine.isFolderRef.current[full]) return;
          const path = currentEngine.pathsRef.current[full];
          if (path) void options.openNote?.(path, { mode: "tab" });
          currentEngine.closeMenu();
        },
        onCenter: (full) => {
          currentEngine.centerOn(full);
          currentEngine.closeMenu();
        },
        onOpenLocalGraph: (full) => {
          const path = currentEngine.pathsRef.current[full];
          if (path) leafState.setLocalRoot(path);
          leafState.setLocal(true);
          currentEngine.closeMenu();
        },
        onExpand: (full) => {
          const path = currentEngine.pathsRef.current[full];
          if (path) leafState.setLocalRoot(path);
          leafState.setLocal(true);
          leafState.setLocalDepth(
            Math.min(leafState.getState().localDepth + 1, 4),
          );
          currentEngine.closeMenu();
        },
        onFilter: (full) => {
          const path = currentEngine.pathsRef.current[full];
          if (path) leafState.setQuery(`tag:${path}`);
          currentEngine.closeMenu();
        },
      });
      contextMenu = menuHost;

      currentEngine.start();
      applyRestoredCamera(currentEngine, initialViewState?.camera);

      syncControlsPanel(
        leafState.getState().controlsOpen,
        viewDom.root,
        leafState,
        currentEngine,
      );

      const viewStateReg = ctx.registerViewStateProvider
        ? ctx.registerViewStateProvider({ getViewState: captureViewState })
        : ctx.app.viewStates.register(ctx.leaf.id, {
            getViewState: captureViewState,
          });
      mountDisposables.add(() => viewStateReg.dispose());

      const saveScheduler = new RunOnceScheduler(() => {
        options.scheduleWorkspaceSave?.();
      }, 400);
      mountDisposables.add(() => saveScheduler.dispose());

      const localRebuildScheduler = new RunOnceScheduler(() => {
        currentEngine.rebuild();
      }, 120);
      rebuildScheduler = localRebuildScheduler;
      mountDisposables.add(() => localRebuildScheduler.dispose());

      const leafHandleReg = graphSessions?.registerLeaf(ctx.leaf.id, {
        startProgression: () => currentEngine.startProgression(),
        startRadialProgression: () => currentEngine.startRadialProgression(),
      });
      if (leafHandleReg) {
        mountDisposables.add(() => leafHandleReg.dispose());
      }

      mountDisposables.add(
        ctx.app.events.on("vault:reset", () => {
          currentEngine.stopProgression();
        }),
      );

      mountDisposables.add(
        leafState.subscribe((next, prev) => {
          controlsRef.current = { ...next, activeNotePath };
          saveScheduler.schedule();

          if (next.controlsOpen !== prev.controlsOpen) {
            syncControlsPanel(
              next.controlsOpen,
              viewDom.root,
              leafState,
              currentEngine,
            );
          }
          if (next.local !== prev.local) {
            viewDom.rippleBtn.element.hidden = next.local;
          }
          if (
            next.repelStrength !== prev.repelStrength ||
            next.linkDistance !== prev.linkDistance ||
            next.linkStrength !== prev.linkStrength ||
            next.centerStrength !== prev.centerStrength
          ) {
            currentEngine.updateForces({
              repelStrength: next.repelStrength,
              linkDistance: next.linkDistance,
              linkStrength: next.linkStrength,
              centerStrength: next.centerStrength,
            });
          }
          if (next.colorGroups !== prev.colorGroups) {
            const queriesChanged =
              next.colorGroups.length !== prev.colorGroups.length ||
              next.colorGroups.some(
                (g, i) => g.query !== prev.colorGroups[i]?.query,
              );
            if (queriesChanged) localRebuildScheduler.schedule();
            else currentEngine.recolor();
          }
          if (shouldRefreshDisplayForChange(next, prev)) {
            currentEngine.refreshDisplay();
          }
          if (shouldRebuildForChange(next, prev)) {
            localRebuildScheduler.schedule();
          }
        }),
      );

      const loadedEffect = effect(() => {
        const isLoaded = currentEngine.loaded.get();
        const err = currentEngine.error.get();
        viewDom.loadingEl.hidden = isLoaded || Boolean(err);
        viewDom.errorEl.hidden = !err;
        viewDom.errorDetail.textContent = err ?? "";
      });
      mountDisposables.add(() => loadedEffect.dispose());

      const hoverEffect = effect(() => {
        const hover = currentEngine.hover.get();
        const preview = currentEngine.preview.get();
        const showTooltip =
          hover !== null &&
          !hover.isTag &&
          !hover.isFolder &&
          Boolean(preview?.excerpt);
        viewDom.tooltipEl.hidden = !showTooltip;
        if (showTooltip && hover && preview?.excerpt) {
          viewDom.tooltipEl.style.left = `${hover.x + 12}px`;
          viewDom.tooltipEl.style.top = `${hover.y + 44}px`;
          viewDom.tooltipBody.textContent = preview.excerpt;
        }
      });
      mountDisposables.add(() => hoverEffect.dispose());

      const menuEffect = effect(() => {
        const menu = currentEngine.menu.get();
        menuHost.update(
          menu ? { x: menu.x, y: menu.y, full: menu.full, isTag: menu.isTag, isFolder: menu.isFolder } : null,
        );
      });
      mountDisposables.add(() => menuEffect.dispose());

      syncActiveNoteSub();
    },

    updateState(nextState: unknown): void {
      if (disposed || !state) return;
      const parsed = extractInitialViewState(nextState);
      if (!parsed) return;
      const { camera, ...controlPatch } = parsed;
      state.setControls(controlPatch);
      applyRestoredCamera(engine, camera);
    },

    onShow: () => applyVisibility(true),
    onHide: () => applyVisibility(false),
    getViewState: () => captureViewState(),

    dispose(): void {
      if (disposed) return;
      disposed = true;
      activeNoteUnsub?.();
      activeNoteUnsub = null;
      teardownControls();
      contextMenu?.destroy();
      contextMenu = null;
      mountDisposables?.dispose();
      mountDisposables = null;
      engine?.dispose();
      engine = null;
      dom?.destroy();
      dom = null;
      rebuildScheduler = null;
      state = null;
    },
  };
}
