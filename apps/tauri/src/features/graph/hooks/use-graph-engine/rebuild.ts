//! Visible/local subset rebuild: filter the full graph (query + orphan +
//! attachment gates), narrow to the local BFS neighborhood when enabled,
//! then re-seed the renderer + worker with the resulting subset.

import type { EngineContext } from "./context";
import { buildVisible } from "../../lib/filters";
import { buildSubset, localSubset } from "../../lib/localGraph";
import { buildColorArray } from "../../lib/themeColors";
import { buildColorContext } from "./theme";

/**
 * Rebuild the active subset from the current controls and re-seed the
 * renderer/worker with it. Stored in `ctx.rebuildRef` so the mount effect
 * stays stable; callers invoke it via the hook's stable `rebuild()`.
 */
export function initRebuild(ctx: EngineContext): void {
  const rebuild = () => {
    const paths = ctx.pathsRef.current;
    if (!paths.length) return;
    const c = ctx.controls.current;
    let finalVisible = buildVisible(c.query, {
      paths,
      tags: ctx.tagsRef.current,
      isTag: ctx.isTagRef.current,
      isFolder: ctx.isFolderRef.current,
      isUnresolved: ctx.isUnresolvedRef.current,
      adj: ctx.adjRef.current,
      attach: ctx.attachRef.current,
      showOrphans: c.showOrphans,
      showTags: c.showTags,
      showFolders: c.showFolders,
      showAttach: c.showAttach,
      hideUnresolved: c.hideUnresolved ?? true,
    });
    // Local graph: keep only nodes within BFS depth of the root note.
    if (c.local) {
      const sub = localSubset(
        finalVisible,
        ctx.adjRef.current,
        c.localRoot ?? c.activeNotePath,
        c.localDepth,
        paths,
        {
          forwardAdj: ctx.forwardAdjRef.current,
          backwardAdj: ctx.backwardAdjRef.current,
          forelinks: c.localForelinks ?? true,
          backlinks: c.localBacklinks ?? true,
        },
      );
      if (sub) finalVisible = sub;
    }
    // Resolve the local root's full-graph index for interlinks filtering.
    const localRootPath = c.localRoot ?? c.activeNotePath;
    const localRootIdx =
      c.local && localRootPath ? paths.indexOf(localRootPath) : null;
    const subset = buildSubset({
      visible: finalVisible,
      fullEdges: ctx.edgesRef.current,
      fullWeights: ctx.edgeWeightsRef.current,
      scaleInputs: ctx.scaleInputsRef.current,
      interlinks: c.localInterlinks ?? true,
      localRootIdx,
    });
    const map = subset.map;
    ctx.activeMapRef.current = map;
    ctx.activeEdgesRef.current = Uint32Array.from(subset.edges);
    ctx.activeEdgeWeightsRef.current = Float32Array.from(subset.edgeWeights);
    ctx.edgeFlagsRef.current = new Float32Array(subset.edges.length / 2);
    ctx.edgeFlagsDirtyRef.current = true;
    ctx.activeAdjRef.current = subset.adj;
    ctx.activeEdgeAdjRef.current = subset.edgeAdj;
    ctx.sizesRef.current = subset.sizes;
    if (ctx.frameRef.current) {
      ctx.spatialGridRef.current.build(
        ctx.frameRef.current.positions,
        subset.sizes,
        map.length,
      );
    }
    // Auto-fit the camera to the new active subset so filtered views (e.g. tag clicks)
    // frame immediately at readable scale, but preserve an already restored/fitted camera.
    if (!ctx.viewRef.current.fitted) {
      ctx.viewRef.current.fitted = map.length === 0;
    }
    // Rebuild renderer color + reset hover flags for the new subset.
    const renderer = ctx.rendererRef.current;
    if (!renderer) return;
    renderer.setSizes(subset.sizes);
    renderer.setNodeSizeMult(c.nodeSizeMult ?? 1);
    renderer.setLineSizeMult(c.lineSizeMult ?? 1);
    renderer.setShapes(
      Float32Array.from(map, (full) => (ctx.isFolderRef.current[full] ? 1 : 0)),
    );
    renderer.setColors(buildColorArray(map, buildColorContext(ctx)));
    renderer.setEdges(Uint32Array.from(subset.edges), subset.edges.length / 2);
    renderer.setEdgeWeights(Float32Array.from(subset.edgeWeights));
    // Static per-edge hierarchy flag: 1 when either endpoint is a folder, so
    // the edge shader can push folder edges back behind note↔note links.
    const isFolderFull = ctx.isFolderRef.current;
    const edgeCount = subset.edges.length / 2;
    const folderEdges = new Float32Array(edgeCount);
    for (let e = 0; e < edgeCount; e++) {
      folderEdges[e] =
        isFolderFull[map[subset.edges[e * 2]]] ||
        isFolderFull[map[subset.edges[e * 2 + 1]]]
          ? 1
          : 0;
    }
    renderer.setEdgeFolders(folderEdges);
    if (ctx.flagsRef.current.length !== map.length) {
      ctx.flagsRef.current = new Float32Array(map.length);
    } else {
      ctx.flagsRef.current.fill(0);
    }
    ctx.flagsDirtyRef.current = true;
    renderer.setHasHover(false);

    if (!ctx.syntheticRef.current) {
      if (ctx.simRef.current) {
        const repel = 1000 * Math.pow(Math.max(0, c.repelStrength ?? 10) / 10, 3);
        const dist = Math.max(10, c.linkDistance ?? 250);
        const strength = Math.max(0, c.linkStrength ?? 1);
        const gravity = Math.max(0, c.centerStrength ?? 0.52) * 0.5;
        ctx.simRef.current.updateParams({
          repulsion: repel,
          springLength: dist,
          springStrength: strength,
          gravity,
        });
        ctx.simRef.current.build(map.length, Uint32Array.from(subset.edges));
        ctx.rendererRef.current?.setSimSource(ctx.simRef.current);
        const freshPositions = ctx.simRef.current.readPositions();
        ctx.frameRef.current = {
          positions: freshPositions,
          nodeCount: map.length,
          alpha: 1.0,
        };
        ctx.rendererRef.current?.setPositions(freshPositions);
      } else {
        ctx.workerRef.current?.postMessage({
          action: "build",
          nodeCount: map.length,
          edges: Uint32Array.from(subset.edges),
        });
        ctx.workerRef.current?.postMessage({
          action: "setParams",
          repelStrength: c.repelStrength ?? 10,
          linkDistance: c.linkDistance ?? 250,
          linkStrength: c.linkStrength ?? 1,
          centerStrength: c.centerStrength ?? 0.52,
        });
      }
    } else if (map.length === 0) {
      renderer.setPositions(new Float32Array(0));
    }
    ctx.dirtyRef.current = true;
  };
  ctx.rebuildRef.current = rebuild;
}
