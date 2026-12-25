import { RunOnceScheduler } from "@workspace/utils";
import {
  decodeGraphSessionOpen,
  type DecodedGraphSessionFull,
} from "../../lib/graphSessionWire";
import { emitGraphError, emitGraphFrame } from "../../lib/benchState";
import { buildAlphaArray, buildColorArray } from "../../lib/themeColors";
import { ensureCameraVisible } from "./camera";
import { buildColorContext } from "./colorContext";
import type { EngineContext, OpenSessionOptions } from "./context";
import { applyTimelapseReveal } from "./reveal";
import { stopTimelapse } from "./timelapse";

export interface Loader {
  destroy: () => void;
}

function uploadFullSession(
  ctx: EngineContext,
  decoded: DecodedGraphSessionFull,
): void {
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
  const leafId = ctx.leafIdRef?.current ?? "graph-leaf";
  const graphSessions = ctx.graphSessionsRef?.current;
  if (graphSessions && !graphSessions.getSessionId(leafId)) {
    ctx.sessionIdRef.current = graphSessions.createSession(leafId);
  }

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
      const sessionService = ctx.graphSessionsRef?.current;
      if (!sessionService) {
        throw new Error("Graph session service unavailable");
      }
      const mappedSession = sessionService.getSessionId(leafId);
      if (mappedSession) {
        ctx.sessionIdRef.current = mappedSession;
      } else {
        ctx.sessionIdRef.current = sessionService.createSession(leafId);
      }
      const outcome = await sessionService.open(ctx.sessionIdRef.current, {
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
      if (!outcome.ok) return;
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
      const sessionService = ctx.graphSessionsRef?.current;
      if (sessionService) {
        void sessionService.closeLeaf(ctx.leafIdRef?.current ?? leafId).catch(() => {});
      }
    },
  };
}
