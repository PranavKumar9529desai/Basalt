// The real vault note-link graph, rendered as a full workbench leaf. Feeds
// `get_graph` to the wasm force graph (lib/graphWorker), then draws on a WebGL2
// canvas (packages/graph) with Obsidian-style interactions + controls:
// hover-highlight, click-to-open, right-click context menu, wheel zoom,
// drag-pan, node drag, filter bar (tag:/path:/ operators), color groups (by
// tag, then folder), local-graph mode from the active note (or a chosen root)
// with a depth control, directional arrows, and display toggles (orphans /
// attachments / text-fade). Text labels use a transparent 2D overlay so the
// GL canvas stays pure geometry (ADR-014: WebGL2, never Canvas2D).
//
// Since ADR-031 §3 the logic lives in features/graph/lib/: this component is
// JSX + store wiring only — the engine (useGraphEngine) owns the renderer,
// worker, data store, subset rebuild, draw loop and event surface; persistence
// (camera/zoom/controls snapshots) is usePersistedGraphState.
import { useEffect, useRef, useState } from "react";
import { useViewServices, type ViewProps } from "@workspace/views";
import { Button } from "@workspace/ui/components/ui/button";
import { GraphControls } from "./GraphControls";
import type { GraphColorGroup, GraphColorMode } from "../types";
import { GraphContextMenu } from "./GraphContextMenu";
import {
  useGraphEngine,
  type GraphEngineControls,
} from "../hooks/use-graph-engine";
import { isDefaultCamera, usePersistedGraphState } from "../lib/persistedState";
import { label } from "@workspace/ui";

export function Graph({ tab }: ViewProps) {
  const services = useViewServices();
  const activeNotePath = services.activeNote?.path ?? null;

  // The leaf-services bag identity changes whenever activeNote/activeTab
  // change, but these callbacks themselves are stable. Mount the worker +
  // renderer ONCE: remounting would reset camera + layout and rerun the whole
  // force sim every time the user switches notes.
  const openNoteRef = useRef<(path: string) => void>(() => {});
  openNoteRef.current = (path) => {
    const target = services.findLinkTarget(path);
    if (target?.type === "folder") services.revealFolder(target.path);
    else services.openNote(target?.path ?? path);
  };

  const [query, setQuery] = useState("");
  const [local, setLocal] = useState(false);
  const [showOrphans, setShowOrphans] = useState(true);
  const [showTags, setShowTags] = useState(false);
  const [showFolders, setShowFolders] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [hideUnresolved, setHideUnresolved] = useState(true);
  const [showArrows, setShowArrows] = useState(false);
  const [repelStrength, setRepelStrength] = useState(10);
  const [linkDistance, setLinkDistance] = useState(250);
  const [linkStrength, setLinkStrength] = useState(1);
  const [centerStrength, setCenterStrength] = useState(0.52);
  const [localDepth, setLocalDepth] = useState(2);
  const [localRoot, setLocalRoot] = useState<string | null>(null);
  const [colorMode, setColorMode] = useState<GraphColorMode>("single");
  const [controlsOpen, setControlsOpen] = useState(true);
  const [colorGroups, setColorGroups] = useState<GraphColorGroup[]>([]);
  const [localForelinks, setLocalForelinks] = useState(true);
  const [localBacklinks, setLocalBacklinks] = useState(true);
  const [localInterlinks, setLocalInterlinks] = useState(true);
  const [nodeSizeMult, setNodeSizeMult] = useState(1);
  const [lineSizeMult, setLineSizeMult] = useState(1);
  const [textFadeMult, setTextFadeMult] = useState(0);
  // Live mirrors of control state so the mount-only engine reads current values.
  const controlsRef = useRef<GraphEngineControls>({
    query: "",
    local: false,
    showOrphans: true,
    showTags: false,
    showFolders: false,
    showAttach: false,
    hideUnresolved: true,
    showArrows: false,
    repelStrength: 10,
    linkDistance: 250,
    linkStrength: 1,
    centerStrength: 0.52,
    activeNotePath: null,
    localDepth: 2,
    localRoot: null,
    colorMode: "single",
    colorGroups: [],
    localForelinks: true,
    localBacklinks: true,
    localInterlinks: true,
    nodeSizeMult: 1,
    lineSizeMult: 1,
    textFadeMult: 0,
  });
  controlsRef.current = {
    query,
    local,
    showOrphans,
    showTags,
    showFolders,
    showAttach,
    hideUnresolved,
    showArrows,
    repelStrength,
    linkDistance,
    linkStrength,
    centerStrength,
    activeNotePath: activeNotePath ?? null,
    localDepth,
    localRoot,
    colorMode,
    colorGroups,
    localForelinks,
    localBacklinks,
    localInterlinks,
    nodeSizeMult,
    lineSizeMult,
    textFadeMult,
  };

  const {
    glRef,
    labelRef,
    wrapRef,
    pathsRef,
    leafKindsRef,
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
  } = useGraphEngine({ openNoteRef, setQuery, controls: controlsRef });

  usePersistedGraphState(
    tab.path,
    {
      query,
      local,
      localDepth,
      localRoot,
      showOrphans,
      showTags,
      showFolders,
      showAttach,
      hideUnresolved,
      showArrows,
      repelStrength,
      linkDistance,
      linkStrength,
      centerStrength,
      colorMode,
      controlsOpen,
      colorGroups,
      localForelinks,
      localBacklinks,
      localInterlinks,
      nodeSizeMult,
      lineSizeMult,
      textFadeMult,
    },
    viewRef,
    (saved) => {
      setQuery(saved.query ?? "");
      setLocal(false);
      setLocalDepth(Math.max(1, Math.min(5, saved.localDepth ?? 2)));
      setLocalRoot(null);
      setShowOrphans(saved.showOrphans ?? true);
      setShowTags(saved.showTags ?? false);
      setShowFolders(saved.showFolders ?? false);
      setShowAttach(saved.showAttach ?? false);
      setHideUnresolved(saved.hideUnresolved ?? true);
      setShowArrows(saved.showArrows ?? false);
      setRepelStrength(saved.repelStrength && saved.repelStrength > 0 ? saved.repelStrength : 10);
      setLinkDistance(saved.linkDistance && saved.linkDistance >= 30 ? saved.linkDistance : 250);
      setLinkStrength(saved.linkStrength && saved.linkStrength > 0 ? saved.linkStrength : 1);
      setCenterStrength(saved.centerStrength && saved.centerStrength > 0 ? saved.centerStrength : 0.52);
      setColorMode(saved.colorMode ?? "single");
      setControlsOpen(saved.controlsOpen ?? true);
      setColorGroups(saved.colorGroups ?? []);
      setLocalForelinks(saved.localForelinks ?? true);
      setLocalBacklinks(saved.localBacklinks ?? true);
      setLocalInterlinks(saved.localInterlinks ?? true);
      setNodeSizeMult(saved.nodeSizeMult ?? 1);
      setLineSizeMult(saved.lineSizeMult ?? 1);
      setTextFadeMult(saved.textFadeMult ?? 0);
      if (saved.camera && !isDefaultCamera(saved.camera)) {
        viewRef.current = { ...saved.camera, fitted: true };
        syncCamera();
      }
    },
    services.persistGraphState,
    services.getGraphState,
  );

  // Live force constants update
  useEffect(() => {
    updateForces({ repelStrength, linkDistance, linkStrength, centerStrength });
  }, [repelStrength, linkDistance, linkStrength, centerStrength, updateForces]);

  // Recolor only — repaints node colors without re-seeding the force sim.
  useEffect(() => {
    recolor();
  }, [colorMode, recolor]);

  // Rebuild the visible subset whenever a control changes (debounced).
  // activeNotePath feeds the local-graph root, so it must rebuild in local
  // mode; in global mode it only affects the highlighted/hovered node, never
  // the visible subset — so we gate it to null there to avoid re-seeding the
  // force sim and resetting the camera whenever the user clicks between notes.
  const rebuildOnActiveNote = local ? activeNotePath : null;
  useEffect(() => {
    const t = setTimeout(() => rebuild(), 120);
    return () => clearTimeout(t);
  }, [
    query,
    showOrphans,
    showTags,
    showFolders,
    showAttach,
    hideUnresolved,
    local,
    localDepth,
    localRoot,
    rebuildOnActiveNote,
    rebuild,
    colorGroups,
    localForelinks,
    localBacklinks,
    localInterlinks,
    nodeSizeMult,
    lineSizeMult,
  ]);

  const centerActive = () => {
    if (!activeNotePath) return;
    const full = pathsRef.current.indexOf(activeNotePath);
    if (full >= 0) centerOn(full);
  };

  const openInNewTab = (full: number) => {
    if (isFolderRef.current[full]) return;
    const path = pathsRef.current[full];
    if (!path) return;
    services
      .resolveViewType(path, leafKindsRef.current[full])
      .then((viewType) =>
        services.openPinned({ path, title: label(path), viewType }),
      );
  };
  const handleMenuOpen = (full: number) => {
    const path = pathsRef.current[full];
    if (path) openNoteRef.current(path);
    closeMenu();
  };
  const handleMenuOpenInNewTab = (full: number) => {
    openInNewTab(full);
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
    setLocalDepth((d) => Math.min(d + 1, 4));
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
      {controlsOpen && (
        <GraphControls
          colorMode={colorMode}
          onColorModeChange={setColorMode}
          query={query}
          onQueryChange={setQuery}
          local={local}
          onToggleLocal={() => setLocal((l) => !l)}
          localDepth={localDepth}
          onLocalDepthChange={setLocalDepth}
          onCenter={centerActive}
          onFit={refit}
          showOrphans={showOrphans}
          onToggleOrphans={() => setShowOrphans((o) => !o)}
          showTags={showTags}
          onToggleTags={() => setShowTags((t) => !t)}
          showFolders={showFolders}
          onToggleFolders={() => setShowFolders((f) => !f)}
          showAttach={showAttach}
          onToggleAttach={() => setShowAttach((a) => !a)}
          hideUnresolved={hideUnresolved}
          onToggleHideUnresolved={() => setHideUnresolved((h) => !h)}
          showArrows={showArrows}
          onToggleArrows={() => setShowArrows((a) => !a)}
          repelStrength={repelStrength}
          onRepelStrengthChange={setRepelStrength}
          linkDistance={linkDistance}
          onLinkDistanceChange={setLinkDistance}
          linkStrength={linkStrength}
          onLinkStrengthChange={setLinkStrength}
          centerStrength={centerStrength}
          onCenterStrengthChange={setCenterStrength}
          onClose={() => setControlsOpen(false)}
          colorGroups={colorGroups}
          onColorGroupsChange={setColorGroups}
          localForelinks={localForelinks}
          onToggleForelinks={() => setLocalForelinks((f) => !f)}
          localBacklinks={localBacklinks}
          onToggleBacklinks={() => setLocalBacklinks((b) => !b)}
          localInterlinks={localInterlinks}
          onToggleInterlinks={() => setLocalInterlinks((i) => !i)}
          nodeSizeMult={nodeSizeMult}
          onNodeSizeMultChange={setNodeSizeMult}
          lineSizeMult={lineSizeMult}
          onLineSizeMultChange={setLineSizeMult}
          textFadeMult={textFadeMult}
          onTextFadeMultChange={setTextFadeMult}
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
        {!controlsOpen && (
          <Button
            variant="outline"
            size="sm"
            style={{ position: "absolute", top: 12, right: 12, zIndex: 10 }}
            onClick={() => setControlsOpen(true)}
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
          <div
            style={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
              zIndex: 4,
            }}
          >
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
            setQuery(`tag:${pathsRef.current[full]}`);
            closeMenu();
          }}
        />
      </div>
    </div>
  );
}
