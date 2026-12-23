// The real vault note-link graph, rendered as a full workbench leaf. Feeds
// native graph session, then draws on a WebGL2 canvas.
// canvas (packages/graph) with Obsidian-style interactions + controls.
// State lives per-leaf in `GraphLeafStore` (provided via `GraphLeafContext`);
// persistence flows through `viewStateRegistry` and `tab.viewState`.
import { Icon } from "@workspace/ui/components/icons";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import { useCallback, useEffect, useRef, useState } from "react";
import { useViewServices, type ViewProps } from "@workspace/views";
import { RunOnceScheduler, type LeafMode } from "@workspace/utils";
import { Button } from "@workspace/ui/components/ui/button";
import { useStore, type StoreApi } from "zustand";
import { GraphControls } from "./GraphControls";
import { GraphContextMenu } from "./GraphContextMenu";
import {
  useGraphEngine,
  type GraphEngineControls,
} from "../hooks/use-graph-engine";
import { MIN_SCALE } from "../lib/geometry";
import { MapAreaCard } from "./MapAreaCard";
import { graphLeafRegistry } from "../lib/graphLeafRegistry";
import {
  createGraphLeafStore,
  GraphLeafContext,
  type GraphControlsData,
  type GraphLeafState,
} from "../store/graphLeafStore";

export function Graph(props: ViewProps) {
  return <GraphLeaf key={props.tab.id} {...props} />;
}

function GraphLeaf({ tab, leaf }: ViewProps) {
  const services = useViewServices();
  const [visible, setVisible] = useState(() => leaf?.isVisible?.() ?? true);
  useEffect(() => {
    const update = () => setVisible(leaf?.isVisible?.() ?? true);
    const subscription = leaf?.onDidChangeVisibility?.(update);
    update();
    return () => {
      if (typeof subscription === "function") subscription();
      else subscription?.dispose?.();
    };
  }, [leaf]);
  const initialViewState =
    tab.viewState &&
    typeof tab.viewState === "object" &&
    "type" in tab.viewState &&
    tab.viewState.type === "graph"
      ? (tab.viewState as Partial<GraphControlsData> & {
          camera?: { scale: number; ox: number; oy: number };
        })
      : undefined;
  const storeRef = useRef<StoreApi<GraphLeafState> | null>(null);
  if (!storeRef.current) {
    storeRef.current = createGraphLeafStore(initialViewState);
  }
  const store = storeRef.current;

  const [activeNotePath, setActiveNotePath] = useState(
    () => services.getActiveNote?.()?.path ?? null,
  );
  useEffect(() => {
    setActiveNotePath(services.getActiveNote?.()?.path ?? null);
    if (!visible) return;
    return services.onActiveNoteChanged?.((note) =>
      setActiveNotePath(note?.path ?? null),
    );
  }, [services, visible]);

  const openNoteRef = useRef<(path: string, mode?: LeafMode) => void>(() => {});
  openNoteRef.current = (path, mode = "current") => {
    const target = services.findLinkTarget(path);
    if (target?.type === "folder") services.revealFolder(target.path);
    else services.openNote(target?.path ?? path, { mode });
  };

  const controlsOpen = useStore(store, (s) => s.controlsOpen);
  const setControlsOpen = useStore(store, (s) => s.setControlsOpen);
  const resetControls = useStore(store, (s) => s.resetControls);
  const local = useStore(store, (s) => s.local);
  const setQuery = useStore(store, (s) => s.setQuery);
  const setLocal = useStore(store, (s) => s.setLocal);
  const setLocalRoot = useStore(store, (s) => s.setLocalRoot);
  const setLocalDepth = useStore(store, (s) => s.setLocalDepth);

  const controlsRef = useRef<GraphEngineControls>({
    ...store.getState(),
    activeNotePath: activeNotePath ?? null,
  });
  controlsRef.current = {
    ...store.getState(),
    activeNotePath: activeNotePath ?? null,
  };

  const {
    glRef,
    labelRef,
    wrapRef,
    pathsRef,
    isFolderRef,
    viewRef,
    hover,
    preview,
    menu,
    loaded,
    error,
    mapInfo,
    recolor,
    refreshDisplay,
    rebuild,
    startProgression,
    startRadialProgression,
    stopProgression,
    centerOn,
    refit,
    resetLayout,
    retry,
    syncCamera,
    closeMenu,
    updateForces,
  } = useGraphEngine({
    openNoteRef,
    setQuery,
    controls: controlsRef,
    vaultPath: services.vaultPath ?? "",
    onFileChanged: services.onVaultLinksChanged,
    onIndexingSettled: services.onIndexingSettled,
  });

  const initialCameraRef = useRef(initialViewState?.camera);
  useEffect(() => {
    const cam = initialCameraRef.current;
    if (
      cam &&
      Number.isFinite(cam.scale) &&
      cam.scale > MIN_SCALE * 1.5 &&
      Number.isFinite(cam.ox) &&
      Number.isFinite(cam.oy)
    ) {
      viewRef.current = { ...cam, placed: true };
      syncCamera();
    }
  }, [viewRef, syncCamera]);

  useEffect(() => {
    const capture = () => ({
      ...store.getState().toViewState(),
      ...(viewRef.current.placed
        ? {
            camera: {
              scale: viewRef.current.scale,
              ox: viewRef.current.ox,
              oy: viewRef.current.oy,
            },
          }
        : {}),
    });
    const viewReg = services.viewStates?.register(tab.id, {
      getViewState: capture,
    });
    const scheduler = new RunOnceScheduler(() => {
      services.scheduleWorkspaceSave?.();
    }, 400);
    const unsub = store.subscribe(() => {
      scheduler.schedule();
    });
    return () => {
      unsub();
      scheduler.dispose();
      services.setTabViewState?.(tab.id, capture());
      viewReg?.dispose();
    };
  }, [tab.id, store, viewRef, services]);

  useEffect(() => {
    return graphLeafRegistry.register(tab.id, {
      startProgression,
      startRadialProgression,
    }).dispose;
  }, [tab.id, startProgression, startRadialProgression]);

  const rebuildSchedulerRef = useRef<RunOnceScheduler | null>(null);
  // StrictMode re-runs effects: the unmount cleanup disposes the scheduler,
  // so schedule through a getter that builds a fresh one instead of hitting
  // a disposed instance (whose schedule is a silent no-op). Same pattern as
  // SearchModal's preview scheduler.
  const rebuildScheduler = useCallback(() => {
    const existing = rebuildSchedulerRef.current;
    if (existing && !existing.isDisposed) return existing;
    const scheduler = new RunOnceScheduler(() => rebuild(), 120);
    rebuildSchedulerRef.current = scheduler;
    return scheduler;
  }, [rebuild]);
  useEffect(() => () => rebuildSchedulerRef.current?.dispose(), []);

  useEffect(() => {
    return store.subscribe((state, prev) => {
      // Update the ref before any consumer reads it: the old split
      // subscriptions recolored from the previous controls.
      controlsRef.current = {
        ...state,
        activeNotePath: activeNotePath ?? null,
      };
      if (
        state.repelStrength !== prev.repelStrength ||
        state.linkDistance !== prev.linkDistance ||
        state.linkStrength !== prev.linkStrength ||
        state.centerStrength !== prev.centerStrength
      ) {
        updateForces({
          repelStrength: state.repelStrength,
          linkDistance: state.linkDistance,
          linkStrength: state.linkStrength,
          centerStrength: state.centerStrength,
        });
      }
      if (state.colorGroups !== prev.colorGroups) {
        const queriesChanged =
          state.colorGroups.length !== prev.colorGroups.length ||
          state.colorGroups.some((g, i) => g.query !== prev.colorGroups[i]?.query);
        if (queriesChanged) {
          rebuildScheduler().schedule();
        } else {
          recolor();
        }
      }
      if (
        state.nodeSizeMult !== prev.nodeSizeMult ||
        state.lineSizeMult !== prev.lineSizeMult ||
        state.showArrows !== prev.showArrows ||
        state.textFadeMult !== prev.textFadeMult ||
        state.overviewLandmarks !== prev.overviewLandmarks ||
        state.labelHalo !== prev.labelHalo
      ) {
        refreshDisplay();
      }
      if (
        state.query !== prev.query ||
        state.showOrphans !== prev.showOrphans ||
        state.showTags !== prev.showTags ||
        state.showFolders !== prev.showFolders ||
        state.showAttach !== prev.showAttach ||
        state.hideUnresolved !== prev.hideUnresolved ||
        state.local !== prev.local ||
        state.localDepth !== prev.localDepth ||
        state.localRoot !== prev.localRoot ||
        state.localForelinks !== prev.localForelinks ||
        state.localBacklinks !== prev.localBacklinks ||
        state.localInterlinks !== prev.localInterlinks ||
        state.layoutMode !== prev.layoutMode ||
        state.mapLens !== prev.mapLens
      ) {
        rebuildScheduler().schedule();
      }
    });
  }, [
    store,
    activeNotePath,
    updateForces,
    recolor,
    refreshDisplay,
    rebuildScheduler,
  ]);

  useEffect(() => {
    if (store.getState().local && activeNotePath) {
      rebuildScheduler().schedule();
    }
  }, [store, activeNotePath, rebuildScheduler]);

  const handleMenuOpen = (full: number) => {
    const path = pathsRef.current[full];
    if (path) openNoteRef.current(path);
    closeMenu();
  };
  const handleMenuOpenInNewTab = (full: number) => {
    if (isFolderRef.current[full]) return;
    const path = pathsRef.current[full];
    if (path) void services.openNote(path, { mode: "tab" });
    closeMenu();
  };
  const handleMenuCenter = (full: number) => {
    centerOn(full);
    closeMenu();
  };
  const handleMenuLocalGraph = (full: number) => {
    const path = pathsRef.current[full];
    if (path) setLocalRoot(path);
    setLocal(true);
    closeMenu();
  };
  const handleMenuExpand = (full: number) => {
    const path = pathsRef.current[full];
    if (path) setLocalRoot(path);
    setLocal(true);
    setLocalDepth(Math.min(store.getState().localDepth + 1, 4));
    closeMenu();
  };

  return (
    <GraphLeafContext.Provider value={store}>
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        minHeight: 0,
        backgroundColor: "var(--sat-graph-background)",
      }}
    >
      <div className="absolute top-3 right-3 z-50 flex items-center gap-1 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]/95 p-1 shadow-[var(--sat-shadow-md)] backdrop-blur-sm">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setControlsOpen(!controlsOpen)}
          aria-label="Graph settings"
        >
          <Icon name="settings" className="size-4" />
        </Button>
        <span
          aria-label="Graph mode"
          className="px-1.5 sat-type-compact text-[var(--sat-text-muted)]"
        >
          {mapInfo ? `Map · ${mapInfo.visibleNotes} notes` : "Classic"}
        </span>
        {!local && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={startRadialProgression}
            aria-label="Start radial ripple animation"
          >
            <Icon name="wand" className="size-4" />
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => {
            stopProgression();
            resetControls();
            rebuild();
            refit();
          }}
          aria-label="Restore default settings"
        >
          <Icon name="rotate" className="size-4" />
        </Button>
      </div>
      {controlsOpen && (
        <GraphControls
          onAnimate={startRadialProgression}
          effectiveMode={mapInfo ? "map" : "classic"}
          mapInfo={mapInfo}
          onResetLayout={resetLayout}
        />
      )}
      <div
        ref={wrapRef}
        style={{
          position: "relative",
          flex: "1 1 auto",
          minHeight: 0,
          overflow: "hidden",
          backgroundColor: "var(--sat-graph-background)",
        }}
      >
        {error && (
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 24,
              textAlign: "center",
              color: "var(--sat-text-primary)",
              fontSize: "var(--sat-type-body)",
              lineHeight: 1.5,
              zIndex: 6,
            }}
          >
            <div>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>
                Graph failed to load
              </div>
              <div style={{ opacity: 0.75 }}>{error}</div>
              <Button
                variant="outline"
                size="sm"
                style={{ marginTop: 12 }}
                onClick={retry}
              >
                Retry
              </Button>
            </div>
          </div>
        )}
        {!loaded && !error && (
          <div className="absolute inset-0 z-[4] flex items-center justify-center pointer-events-none">
            <div className="flex items-center gap-2 sat-type-compact text-[var(--sat-text-muted)]">
              <Spinner className="border-[var(--sat-text-muted)]/30 border-t-[var(--sat-accent-primary)]" />
              <span>Loading graph…</span>
            </div>
          </div>
        )}
        <canvas
          ref={glRef}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            background: "var(--sat-graph-background)",
            display: "block",
            cursor: "grab",
          }}
        />
        <canvas
          ref={labelRef}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            pointerEvents: "none",
          }}
        />
        {/* The canvas label already names the hovered node; the tooltip adds
            only the note excerpt. Showing the title here duplicated the label
            (and the hover set made it look like a second node label). */}
        {hover && mapInfo && (
          <MapAreaCard
            x={hover.x}
            y={hover.y}
            areaIndex={hover.full}
            scene={mapInfo}
          />
        )}
        {!mapInfo && hover && !hover.isTag && !hover.isFolder && preview?.excerpt && (
          <div
            style={{
              position: "absolute",
              left: hover.x + 12,
              top: hover.y + 44,
              maxWidth: 280,
              padding: "6px 8px",
              background: "var(--sat-surface-1)",
              color: "var(--sat-text-primary)",
              fontSize: "var(--sat-type-compact)",
              borderRadius: 6,
              pointerEvents: "none",
              whiteSpace: "pre-wrap",
              boxShadow: "0 2px 10px rgba(0,0,0,0.45)",
              zIndex: 5,
            }}
          >
            <div
              style={{
                opacity: 0.85,
                lineHeight: 1.45,
                maxHeight: 120,
                overflow: "hidden",
                display: "-webkit-box",
                WebkitLineClamp: 6,
                WebkitBoxOrient: "vertical",
              }}
            >
              {preview.excerpt}
            </div>
          </div>
        )}
        <GraphContextMenu
          menu={menu}
          isTag={menu?.isTag ?? false}
          isFolder={menu?.isFolder ?? false}
          onOpen={handleMenuOpen}
          onOpenInNewTab={handleMenuOpenInNewTab}
          onCenter={handleMenuCenter}
          onOpenLocalGraph={handleMenuLocalGraph}
          onExpand={handleMenuExpand}
          onFilter={(full) => {
            setQuery(`tag:${pathsRef.current[full]}`);
            closeMenu();
          }}
        />
      </div>
    </div>
    </GraphLeafContext.Provider>
  );
}
