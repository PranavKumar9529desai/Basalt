// The real vault note-link graph, rendered as a full workbench leaf. Feeds
// `get_graph` to the wasm force graph (lib/graphWorker), then draws on a WebGL2
// canvas (packages/graph) with Obsidian-style interactions + controls.
// Since ADR-043 §3 the logic lives in features/graph/lib/: this component is
// JSX + store wiring only — the engine (useGraphEngine) owns the renderer,
// worker, data store, subset rebuild, draw loop and event surface; persistence
// is usePersistedGraphState. State is centralized in useGraphControlsStore.
import { Icon } from "@workspace/ui/components/icons";
import { Spinner } from "@workspace/ui/components/ui/spinner";
import { useEffect, useMemo, useRef, useState } from "react";
import { RunOnceScheduler } from "@workspace/utils";
import { useViewServices, type ViewProps } from "@workspace/views";
import { commandDeclaration, COMMANDS } from "@workspace/commands";
import {
  commandContributionHost,
  featureOwnerId,
} from "@workspace/keybindings";
import { Button } from "@workspace/ui/components/ui/button";
import { GraphControls } from "./GraphControls";
import { GraphContextMenu } from "./GraphContextMenu";
import {
  useGraphEngine,
  type GraphEngineControls,
} from "../hooks/use-graph-engine";
import { MIN_SCALE } from "../lib/geometry";
import { usePersistedGraphState } from "../lib/persistedState";
import { useGraphControlsStore } from "../store";
import type { LeafMode } from "@workspace/utils";

export function Graph({ tab }: ViewProps) {
  const services = useViewServices();
  const [activeNotePath, setActiveNotePath] = useState(
    () => services.getActiveNote?.()?.path ?? null,
  );
  useEffect(() => {
    setActiveNotePath(services.getActiveNote?.()?.path ?? null);
    return services.onActiveNoteChanged?.((note) =>
      setActiveNotePath(note?.path ?? null),
    );
  }, [services]);

  const openNoteRef = useRef<(path: string, mode?: LeafMode) => void>(() => {});
  openNoteRef.current = (path, mode = "current") => {
    const target = services.findLinkTarget(path);
    if (target?.type === "folder") services.revealFolder(target.path);
    else services.openNote(target?.path ?? path, { mode });
  };

  const controlsOpen = useGraphControlsStore((s) => s.controlsOpen);
  const setControlsOpen = useGraphControlsStore((s) => s.setControlsOpen);
  const resetControls = useGraphControlsStore((s) => s.resetControls);
  const local = useGraphControlsStore((s) => s.local);
  const setQuery = useGraphControlsStore((s) => s.setQuery);
  const setControls = useGraphControlsStore((s) => s.setControls);
  const setLocal = useGraphControlsStore((s) => s.setLocal);
  const setLocalRoot = useGraphControlsStore((s) => s.setLocalRoot);
  const setLocalDepth = useGraphControlsStore((s) => s.setLocalDepth);

  const controlsRef = useRef<GraphEngineControls>({
    ...useGraphControlsStore.getState(),
    activeNotePath: activeNotePath ?? null,
  });
  controlsRef.current = {
    ...useGraphControlsStore.getState(),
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
    refreshDisplay,
    rebuild,
    startProgression,
    startRadialProgression,
    stopProgression,
    centerOn,
    refit,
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
  });

  usePersistedGraphState(
    tab.path,
    viewRef,
    (saved) => {
      setControls({
        query: saved.query ?? "",
        local: false,
        localDepth: Math.max(1, Math.min(5, saved.localDepth ?? 1)),
        localRoot: null,
        showOrphans: saved.showOrphans ?? true,
        showTags: saved.showTags ?? false,
        showFolders: saved.showFolders ?? false,
        showAttach: saved.showAttach ?? false,
        hideUnresolved: saved.hideUnresolved ?? false,
        showArrows: saved.showArrows ?? false,
        repelStrength:
          saved.repelStrength && saved.repelStrength > 0
            ? saved.repelStrength
            : 10,
        linkDistance:
          saved.linkDistance && saved.linkDistance >= 30
            ? saved.linkDistance
            : 250,
        linkStrength:
          saved.linkStrength && saved.linkStrength > 0 ? saved.linkStrength : 1,
        centerStrength:
          saved.centerStrength && saved.centerStrength > 0
            ? saved.centerStrength
            : 0.52,
        controlsOpen: saved.controlsOpen ?? true,
        colorGroups: saved.colorGroups ?? [],
        localForelinks: saved.localForelinks ?? true,
        localBacklinks: saved.localBacklinks ?? true,
        localInterlinks: saved.localInterlinks ?? false,
        nodeSizeMult: saved.nodeSizeMult ?? 1,
        lineSizeMult: saved.lineSizeMult ?? 1,
        textFadeMult: saved.textFadeMult ?? 0,
      });
      if (saved.camera) {
        if (saved.camera.scale > MIN_SCALE * 1.5) {
          viewRef.current = { ...saved.camera, placed: true };
          syncCamera();
        } else {
          viewRef.current.placed = false;
        }
      }
    },
    services.persistGraphState,
    services.getGraphState,
  );

  // A restored snapshot deliberately clears local mode. Reapply the one-shot
  // `graph:open-local` intent after the restore effect has run, so the leaf
  // opens scoped to the note that was active when the command fired.
  useEffect(() => {
    const pending = useGraphControlsStore
      .getState()
      .consumePendingLocalRoot();
    if (pending !== null) {
      useGraphControlsStore.getState().setControls({
        local: true,
        localRoot: pending,
      });
    }
  }, []);

  useEffect(() => {
    const registration = commandContributionHost.apply(
      featureOwnerId("graph"),
      [
        commandDeclaration("graph:animate", {
          available: () => true,
          action: () => startProgression(),
        }),
        commandDeclaration("graph:animate:radial", {
          available: () => true,
          action: () => startRadialProgression(),
        }),
      ],
      {
        manifest: COMMANDS.filter(
          (entry) =>
            entry.id === "graph:animate" || entry.id === "graph:animate:radial",
        ),
      },
    );
    return () => registration.dispose();
  }, [startProgression, startRadialProgression]);

  const rebuildScheduler = useMemo(
    () => new RunOnceScheduler(() => rebuild(), 120),
    [rebuild],
  );

  useEffect(() => {
    return useGraphControlsStore.subscribe((state, prev) => {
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
        recolor();
      }
      if (
        state.nodeSizeMult !== prev.nodeSizeMult ||
        state.lineSizeMult !== prev.lineSizeMult ||
        state.showArrows !== prev.showArrows ||
        state.textFadeMult !== prev.textFadeMult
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
        state.localInterlinks !== prev.localInterlinks
      ) {
        rebuildScheduler.schedule();
      }
    });
  }, [
    activeNotePath,
    updateForces,
    recolor,
    refreshDisplay,
    rebuildScheduler,
  ]);

  useEffect(() => {
    if (useGraphControlsStore.getState().local && activeNotePath) {
      rebuildScheduler.schedule();
    }
  }, [activeNotePath, rebuildScheduler]);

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
    setLocalDepth(Math.min(useGraphControlsStore.getState().localDepth + 1, 4));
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
      <div className="absolute top-3 right-3 z-50 flex items-center gap-1 rounded-md border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)]/95 p-1 shadow-[var(--sat-shadow-md)] backdrop-blur-sm">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setControlsOpen(!controlsOpen)}
          aria-label="Graph settings"
        >
          <Icon name="settings" className="size-4" />
        </Button>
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
            refit();
          }}
          aria-label="Restore default settings"
        >
          <Icon name="rotate" className="size-4" />
        </Button>
      </div>
      {controlsOpen && <GraphControls onAnimate={startRadialProgression} />}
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
        {hover && !hover.isTag && !hover.isFolder && preview?.excerpt && (
          <div
            style={{
              position: "absolute",
              left: hover.x + 10,
              top: hover.y + 10,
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
  );
}
