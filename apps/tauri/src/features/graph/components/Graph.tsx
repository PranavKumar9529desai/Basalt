// The real vault note-link graph, rendered as a full workbench leaf. Feeds
// `get_graph` to the wasm force graph (lib/graphWorker), then draws on a WebGL2
// canvas (packages/graph) with Obsidian-style interactions + controls.
// Since ADR-031 §3 the logic lives in features/graph/lib/: this component is
// JSX + store wiring only — the engine (useGraphEngine) owns the renderer,
// worker, data store, subset rebuild, draw loop and event surface; persistence
// is usePersistedGraphState. State is centralized in useGraphControlsStore.
import { useEffect, useMemo, useRef } from "react";
import { RunOnceScheduler } from "@workspace/utils";
import { useViewServices, type ViewProps } from "@workspace/views";
import { Button } from "@workspace/ui/components/ui/button";
import { GraphControls } from "./GraphControls";
import { GraphContextMenu } from "./GraphContextMenu";
import {
  useGraphEngine,
  type GraphEngineControls,
} from "../hooks/use-graph-engine";
import { usePersistedGraphState } from "../lib/persistedState";
import { useGraphControlsStore } from "../store";

export function Graph({ tab }: ViewProps) {
  const services = useViewServices();
  const activeNotePath = services.activeNote?.path ?? null;

  const openNoteRef = useRef<(path: string) => void>(() => {});
  openNoteRef.current = (path) => {
    const target = services.findLinkTarget(path);
    if (target?.type === "folder") services.revealFolder(target.path);
    else services.openNote(target?.path ?? path);
  };

  const controls = useGraphControlsStore();
  const controlsRef = useRef<GraphEngineControls>({
    ...controls,
    activeNotePath: activeNotePath ?? null,
  });
  controlsRef.current = {
    ...controls,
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
    recolor,
    rebuild,
    centerOn,
    refit,
    retry,
    syncCamera,
    closeMenu,
    updateForces,
  } = useGraphEngine({
    openNoteRef,
    setQuery: controls.setQuery,
    controls: controlsRef,
    onFileChanged: services.onFileChanged,
  });

  usePersistedGraphState(
    tab.path,
    controls,
    viewRef,
    (saved) => {
      controls.setControls({
        query: saved.query ?? "",
        local: false,
        localDepth: Math.max(1, Math.min(5, saved.localDepth ?? 2)),
        localRoot: null,
        showOrphans: saved.showOrphans ?? true,
        showTags: saved.showTags ?? false,
        showFolders: saved.showFolders ?? false,
        showAttach: saved.showAttach ?? false,
        hideUnresolved: saved.hideUnresolved ?? true,
        showArrows: saved.showArrows ?? false,
        repelStrength: saved.repelStrength && saved.repelStrength > 0 ? saved.repelStrength : 10,
        linkDistance: saved.linkDistance && saved.linkDistance >= 30 ? saved.linkDistance : 250,
        linkStrength: saved.linkStrength && saved.linkStrength > 0 ? saved.linkStrength : 1,
        centerStrength: saved.centerStrength && saved.centerStrength > 0 ? saved.centerStrength : 0.52,
        colorMode: saved.colorMode ?? "single",
        controlsOpen: saved.controlsOpen ?? true,
        colorGroups: saved.colorGroups ?? [],
        localForelinks: saved.localForelinks ?? true,
        localBacklinks: saved.localBacklinks ?? true,
        localInterlinks: saved.localInterlinks ?? true,
        nodeSizeMult: saved.nodeSizeMult ?? 1,
        lineSizeMult: saved.lineSizeMult ?? 1,
        textFadeMult: saved.textFadeMult ?? 0,
      });
      if (saved.camera) {
        viewRef.current = { ...saved.camera, fitted: true };
        syncCamera();
      }
    },
    services.persistGraphState,
    services.getGraphState,
  );

  useEffect(() => {
    updateForces({
      repelStrength: controls.repelStrength,
      linkDistance: controls.linkDistance,
      linkStrength: controls.linkStrength,
      centerStrength: controls.centerStrength,
    });
  }, [
    controls.repelStrength,
    controls.linkDistance,
    controls.linkStrength,
    controls.centerStrength,
    updateForces,
  ]);

  useEffect(() => {
    recolor();
  }, [controls.colorMode, recolor]);

  const rebuildOnActiveNote = controls.local ? activeNotePath : null;
  const rebuildScheduler = useMemo(
    () => new RunOnceScheduler(() => rebuild(), 120),
    [rebuild],
  );
  useEffect(() => {
    rebuildScheduler.schedule();
    return () => rebuildScheduler.cancel();
  }, [
    controls.query,
    controls.showOrphans,
    controls.showTags,
    controls.showFolders,
    controls.showAttach,
    controls.hideUnresolved,
    controls.local,
    controls.localDepth,
    controls.localRoot,
    rebuildOnActiveNote,
    rebuildScheduler,
    rebuild,
    controls.colorGroups,
    controls.localForelinks,
    controls.localBacklinks,
    controls.localInterlinks,
    controls.nodeSizeMult,
    controls.lineSizeMult,
  ]);

  const centerActive = () => {
    if (!activeNotePath) return;
    const full = pathsRef.current.indexOf(activeNotePath);
    if (full >= 0) centerOn(full);
  };

  const handleMenuOpen = (full: number) => {
    const path = pathsRef.current[full];
    if (path) openNoteRef.current(path);
    closeMenu();
  };
  const handleMenuOpenInNewTab = (full: number) => {
    if (isFolderRef.current[full]) return;
    const path = pathsRef.current[full];
    if (path) void services.openNote(path, { mode: "pinned" });
    closeMenu();
  };
  const handleMenuCenter = (full: number) => {
    centerOn(full);
    closeMenu();
  };
  const handleMenuLocalGraph = (full: number) => {
    const path = pathsRef.current[full];
    if (path) controls.setLocalRoot(path);
    controls.setLocal(true);
    closeMenu();
  };
  const handleMenuExpand = (full: number) => {
    const path = pathsRef.current[full];
    if (path) controls.setLocalRoot(path);
    controls.setLocal(true);
    controls.setLocalDepth(Math.min(controls.localDepth + 1, 4));
    closeMenu();
  };

  return (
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
      {controls.controlsOpen && (
        <GraphControls onCenter={centerActive} onFit={refit} />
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
        {!controls.controlsOpen && (
          <Button
            variant="outline"
            size="sm"
            style={{ position: "absolute", top: 12, right: 12, zIndex: 10 }}
            onClick={() => controls.setControlsOpen(true)}
          >
            Graph settings
          </Button>
        )}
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
              fontSize: 13,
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
            <div className="flex items-center gap-2 text-xs text-[var(--sat-text-muted)]">
              <span className="h-4 w-4 rounded-full border-2 border-[var(--sat-text-muted)]/30 border-t-[var(--sat-accent-primary)] animate-spin" />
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
        {hover && (
          <div
            style={{
              position: "absolute",
              left: hover.x + 10,
              top: hover.y + 10,
              maxWidth: 280,
              padding: "6px 8px",
              background: "var(--sat-surface-1)",
              color: "var(--sat-text-primary)",
              fontSize: 12,
              borderRadius: 6,
              pointerEvents: "none",
              whiteSpace: "pre-wrap",
              boxShadow: "0 2px 10px rgba(0,0,0,0.45)",
              zIndex: 5,
            }}
          >
            <div
              style={{
                fontWeight: 600,
                marginBottom: hover.isTag || hover.isFolder || !preview ? 0 : 4,
              }}
            >
              {hover.title}
            </div>
            {!hover.isTag && !hover.isFolder && preview && preview.excerpt && (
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
            )}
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
            controls.setQuery(`tag:${pathsRef.current[full]}`);
            closeMenu();
          }}
        />
      </div>
    </div>
  );
}
