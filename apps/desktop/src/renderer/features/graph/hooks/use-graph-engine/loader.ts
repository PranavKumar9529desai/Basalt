import { RunOnceScheduler } from "@workspace/utils";
import { getViewEndpoints } from "@workspace/views";
import {
  decodeGraphSessionOpen,
  type DecodedGraphSessionFull,
} from "../../lib/graphSessionWire";
import { emitGraphError, emitGraphFrame } from "../../lib/benchState";
import { buildAlphaArray, buildColorArray } from "../../lib/themeColors";
import { buildMapColors, buildMapDisplayPaths } from "../../lib/mapScene";
import { ensureCameraVisible } from "./camera";
import { buildColorContext } from "./colorContext";
import type { EngineContext, OpenSessionOptions } from "./context";
import { applyTimelapseReveal } from "./reveal";
import { stopTimelapse } from "./timelapse";

export interface Loader {
  destroy: () => void;
}

function uploadMapSession(
  ctx: EngineContext,
  decoded: DecodedGraphSessionFull,
): void {
  const map = decoded.map;
  if (!map) return;
  const n = decoded.nodeCount;
  const identityMap: number[] = Array.from({ length: n }, (_, i) => i);

  ctx.pathsRef.current = buildMapDisplayPaths(map.areas);
  ctx.tagsRef.current = [];
  ctx.attachRef.current = Array.from({ length: n }, () => false);
  ctx.isTagRef.current = Array.from({ length: n }, () => false);
  ctx.isFolderRef.current = Array.from({ length: n }, () => true);
  ctx.isUnresolvedRef.current = Array.from({ length: n }, () => false);
  ctx.leafKindsRef.current = Array.from({ length: n }, () => null);
  ctx.edgesRef.current = decoded.edges;
  ctx.edgeWeightsRef.current = new Float32Array(map.edgeWeights);
  ctx.clusterRef.current = decoded.clusters;
  ctx.adjRef.current = decoded.adj;
  ctx.forwardAdjRef.current = decoded.forwardAdj;
  ctx.backwardAdjRef.current = [];
  ctx.sizesRef.current = decoded.sizes;
  ctx.landmarkScoresRef.current = decoded.landmarkScores;
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  const scores = decoded.landmarkScores;
  order.sort((a, b) => {
    const diff = (scores[b] ?? 0) - (scores[a] ?? 0);
    return diff !== 0 ? diff : a - b;
  });
  ctx.landmarkOrderRef.current = order;
  ctx.colorGroupIndicesRef.current = decoded.colorGroupIndices;
  ctx.edgeFoldersRef.current = decoded.edgeFolders;
  ctx.edgeDuplicatesRef.current = decoded.edgeDuplicates;
  ctx.revealRef.current = decoded.reveal;

  ctx.mapRef.current = {
    effectiveMode: "map",
    lens: map.lens,
    visibleNotes: map.visibleNotes,
    areas: map.areas,
    edgeWeights: map.edgeWeights,
    edges: decoded.edges,
  };
  ctx.setMapInfo(ctx.mapRef.current);

  ctx.activeMapRef.current = identityMap;
  ctx.activeEdgesRef.current = decoded.edges;
  ctx.activeAdjRef.current = decoded.adj;
  ctx.activeEdgeAdjRef.current = decoded.edgeAdj;

  ctx.flagsRef.current = new Float32Array(n);
  ctx.flagsDirtyRef.current = true;
  ctx.edgeFlagsRef.current = new Float32Array(decoded.edgeCount);
  ctx.edgeFlagsDirtyRef.current = true;
  ctx.hoverRef.current = -1;
  ctx.hoverFadeRef.current = 0;
  ctx.hoverEdgeFullRef.current = -1;
  ctx.setHover(null);
  ctx.setPreview(null);

  const renderer = ctx.rendererRef.current;
  if (renderer) {
    const c = ctx.controls.current;
    renderer.setSizes(decoded.sizes);
    renderer.setNodeSizeMult(c.nodeSizeMult ?? 1);
    renderer.setLineSizeMult(c.lineSizeMult ?? 1);
    renderer.setColors(buildMapColors(n, ctx.themeColorsRef.current));
    const alphas = new Float32Array(n).fill(1);
    ctx.nodeAlphaBaseRef.current = alphas;
    renderer.setNodeAlphas(alphas);
    renderer.setEdges(decoded.edges, decoded.edgeCount);
    renderer.setEdgeFolders(decoded.edgeFolders);
    renderer.setEdgeDuplicates(decoded.edgeDuplicates);
    renderer.setHasHover(false);
    renderer.setHoverFade(0);
    renderer.setHoverSpotlight?.(new Uint32Array(0));
    renderer.setNodeSpotlight?.(-1, null);
    renderer.setPositions(decoded.positions);
  }

  ctx.spatialGridRef.current.markDirty(decoded.positions, decoded.sizes, n);
  ctx.lastArrowFrameRef.current = null;
}

function uploadFullSession(
  ctx: EngineContext,
  decoded: DecodedGraphSessionFull,
): void {
  if (decoded.effectiveMode === "map" && decoded.map) {
    uploadMapSession(ctx, decoded);
    return;
  }
  ctx.mapRef.current = null;
  ctx.setMapInfo(null);
  const n = decoded.nodeCount;
  const identityMap: number[] = Array.from({ length: n }, (_, i) => i);

  ctx.pathsRef.current = decoded.paths;
  ctx.tagsRef.current = [];
  ctx.attachRef.current = decoded.isAttachment;
  ctx.isTagRef.current = decoded.isTag;
  ctx.isFolderRef.current = decoded.isFolder;
  ctx.isUnresolvedRef.current = decoded.isUnresolved;
  ctx.leafKindsRef.current = decoded.leafKinds;
  ctx.edgesRef.current = decoded.edges;
  ctx.edgeWeightsRef.current = new Float32Array(0);
  ctx.clusterRef.current = decoded.clusters;
  ctx.adjRef.current = decoded.adj;
  ctx.forwardAdjRef.current = decoded.forwardAdj;
  ctx.backwardAdjRef.current = [];
  ctx.sizesRef.current = decoded.sizes;
  ctx.landmarkScoresRef.current = decoded.landmarkScores;
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  const scores = decoded.landmarkScores;
  order.sort((a, b) => {
    const diff = (scores[b] ?? 0) - (scores[a] ?? 0);
    return diff !== 0 ? diff : a - b;
  });
  ctx.landmarkOrderRef.current = order;
  ctx.colorGroupIndicesRef.current = decoded.colorGroupIndices;
  ctx.edgeFoldersRef.current = decoded.edgeFolders;
  ctx.edgeDuplicatesRef.current = decoded.edgeDuplicates;
  ctx.revealRef.current = decoded.reveal;

  ctx.activeMapRef.current = identityMap;
  ctx.activeEdgesRef.current = decoded.edges;
  ctx.activeAdjRef.current = decoded.adj;
  ctx.activeEdgeAdjRef.current = decoded.edgeAdj;

  if (ctx.flagsRef.current.length !== n) {
    ctx.flagsRef.current = new Float32Array(n);
  } else {
    ctx.flagsRef.current.fill(0);
  }
  ctx.flagsDirtyRef.current = true;

  if (ctx.edgeFlagsRef.current.length !== decoded.edgeCount) {
    ctx.edgeFlagsRef.current = new Float32Array(decoded.edgeCount);
  } else {
    ctx.edgeFlagsRef.current.fill(0);
  }
  ctx.edgeFlagsDirtyRef.current = true;
  ctx.hoverRef.current = -1;
  ctx.hoverFadeRef.current = 0;
  ctx.hoverEdgeFullRef.current = -1;
  ctx.setHover(null);
  ctx.setPreview(null);

  const renderer = ctx.rendererRef.current;
  if (renderer) {
    const c = ctx.controls.current;
    renderer.setSizes(decoded.sizes);
    renderer.setNodeSizeMult(c.nodeSizeMult ?? 1);
    renderer.setLineSizeMult(c.lineSizeMult ?? 1);
    const colorContext = buildColorContext(ctx);
    renderer.setColors(buildColorArray(identityMap, colorContext));
    const baseAlphas = buildAlphaArray(identityMap, colorContext);
    ctx.nodeAlphaBaseRef.current = baseAlphas;
    renderer.setNodeAlphas(baseAlphas);
    renderer.setEdges(decoded.edges, decoded.edgeCount);
    renderer.setEdgeFolders(decoded.edgeFolders);
    renderer.setEdgeDuplicates(decoded.edgeDuplicates);
    if (ctx.timelapseRevealRef.current) applyTimelapseReveal(ctx);
    renderer.setHasHover(false);
    renderer.setHoverFade(0);
    renderer.setHoverSpotlight?.(new Uint32Array(0));
    renderer.setNodeSpotlight?.(-1, null);
    renderer.setPositions(decoded.positions);
  }

  ctx.spatialGridRef.current.markDirty(decoded.positions, decoded.sizes, n);
  ctx.lastArrowFrameRef.current = null;
}

/**
 * Open and maintain the native core-process `graph_session`.
 * Handles debounced vault refreshes, indexing-settled refreshes, visibility
 * deferral, sequence-based stale-response rejection, and clean session close.
 */
export function initLoader(ctx: EngineContext): Loader {
  let pendingRefresh = false;
  let disposed = false;
  let seq = 0;
  const isVisible = (): boolean => ctx.visibleRef?.current !== false;

  const openSession = async (opts: OpenSessionOptions = {}): Promise<void> => {
    if (disposed) return;
    const mySeq = ++seq;
    const c = ctx.controls.current;
    const seedPaths =
      opts.respawnSeed && ctx.pathsRef.current.length > 0
        ? ctx.pathsRef.current
        : null;
    const seedPositions =
      opts.respawnSeed && ctx.frameRef.current?.positions
        ? Array.from(ctx.frameRef.current.positions)
        : null;

    try {
      const outcome = await getViewEndpoints().bulk.graph_session_open({
        sessionId: ctx.sessionIdRef.current,
        query: c.query,
        showOrphans: c.showOrphans,
        showTags: c.showTags,
        showFolders: c.showFolders,
        showAttach: c.showAttach,
        hideUnresolved: c.hideUnresolved ?? false,
        local: c.local,
        localRoot: c.localRoot ?? c.activeNotePath ?? null,
        localDepth: c.localDepth,
        localForelinks: c.localForelinks ?? true,
        localBacklinks: c.localBacklinks ?? true,
        localInterlinks: c.localInterlinks ?? false,
        layoutMode: c.layoutMode ?? "auto",
        lens: c.mapLens ?? null,
        colorGroups: (c.colorGroups ?? []).map((g) => ({ query: g.query })),
        forces: {
          centerStrength: c.centerStrength ?? 0.52,
          repelStrength: c.repelStrength ?? 10,
          linkStrength: c.linkStrength ?? 1,
          linkDistance: c.linkDistance ?? 250,
        },
        reheat: opts.reheat ?? null,
        seedPaths,
        seedPositions,
      });

      if (disposed || mySeq !== seq) return;
      if (!outcome.ok) {
        throw new Error(`${outcome.error.code}: ${outcome.error.message}`);
      }
      const buf = outcome.value;
      if (!buf || buf.byteLength === 0) {
        throw new Error("No graph data returned from vault");
      }

      const decoded = decodeGraphSessionOpen(buf);
      if (decoded.unchanged) {
        const frame = {
          positions: decoded.positions,
          nodeCount: decoded.nodeCount,
          alpha: decoded.alpha,
        };
        ctx.frameRef.current = frame;
        ctx.settledRef.current = decoded.settled;
        ctx.spatialGridRef.current.build(
          decoded.positions,
          ctx.sizesRef.current,
          decoded.nodeCount,
        );
        emitGraphFrame(frame);
        ctx.setError(null);
        ctx.setLoaded(true);
        ctx.dirtyRef.current = true;
        return;
      }

      if (decoded.nodeCount === 0 && !c.query && !c.local) {
        throw new Error("No notes are available to graph");
      }

      uploadFullSession(ctx, decoded);
      const frame = {
        positions: decoded.positions,
        nodeCount: decoded.nodeCount,
        alpha: decoded.alpha,
      };
      ctx.frameRef.current = frame;
      ctx.settledRef.current = decoded.settled;
      emitGraphFrame(frame);
      ensureCameraVisible(ctx, !!opts.refitNarrow);
      ctx.setError(null);
      ctx.setLoaded(true);
      ctx.dirtyRef.current = true;
    } catch (err) {
      if (disposed || mySeq !== seq) return;
      const message = err instanceof Error ? err.message : String(err);
      console.error("[graph] graph_session_open failed:", err);
      ctx.setError(message);
      emitGraphError(message);
      ctx.setLoaded(true);
    }
  };

  ctx.openSessionRef.current = openSession;

  const refreshScheduler = new RunOnceScheduler(() => {
    if (!isVisible()) {
      pendingRefresh = true;
      return;
    }
    void openSession();
  }, 150);

  void openSession();

  const unlisten = ctx.onFileChanged?.(() => {
    if (!isVisible()) {
      pendingRefresh = true;
      return;
    }
    refreshScheduler.schedule();
  });

  const unlistenSettled = ctx.onIndexingSettled?.(() => {
    if (!isVisible()) {
      pendingRefresh = true;
      return;
    }
    refreshScheduler.cancel();
    stopTimelapse(ctx);
    ctx.setError(null);
    void openSession();
  });

  const onVisibility = (visible: boolean): void => {
    if (!visible || !pendingRefresh) return;
    pendingRefresh = false;
    void openSession();
  };
  ctx.visibilityListenersRef?.current.add(onVisibility);

  return {
    destroy: () => {
      disposed = true;
      seq++;
      refreshScheduler.dispose();
      ctx.visibilityListenersRef?.current.delete(onVisibility);
      unlisten?.();
      unlistenSettled?.();
      void getViewEndpoints()
        .queries.graph_session_close({ sessionId: ctx.sessionIdRef.current })
        .catch(() => {});
    },
  };
}
