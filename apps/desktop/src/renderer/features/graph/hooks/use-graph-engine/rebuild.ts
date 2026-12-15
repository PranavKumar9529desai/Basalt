//! Visible/local subset rebuild: filter the full graph (query + orphan +
//! attachment gates), narrow to the local BFS neighborhood when enabled,
//! then re-seed the renderer + worker with the resulting subset.

import type { EngineContext, GraphEngineControls } from "./context";
import { buildVisible } from "../../lib/filters";
import { buildSubset, localSubset } from "../../lib/localGraph";
import { buildAlphaArray, buildColorArray } from "../../lib/themeColors";
import {
  layoutKey,
  loadLayout,
  saveLayout,
  topologyKey,
  type LayoutForces,
  type LayoutSignature,
} from "../../lib/layoutCache";
import { centerGravity, linkStrength, repelForce } from "../../lib/forces";
import { buildLayoutSeed, trustStoredLayout } from "../../lib/layoutSeed";
import { buildColorContext } from "./colorContext";
import { applyTimelapseReveal } from "./reveal";

/**
 * Rebuild the active subset from the current controls and re-seed the
 * renderer/worker with it. Stored in `ctx.rebuildRef` so the mount effect
 * stays stable; callers invoke it via the hook's stable `rebuild()`.
 */
export function initRebuild(ctx: EngineContext): void {
  /** View key for the subset the last `rebuild` produced (the key a settle
   *  result would be stored under). */
  let viewKeyForSave: string | null = null;
  /** True when the store already describes this build exactly — nothing to write. */
  let storeUpToDate = false;
  /** Topology hashing sorts the whole graph; it only changes when the snapshot
   *  does, not on every filter keystroke or force slider. */
  let topologyCache: { paths: string[]; edges: Uint32Array; key: string } | null = null;
  /** View-key cache (ADR-0140 decision 50): the subset is a pure function of
   *  the full snapshot (paths/edges identity) plus the view signature, so
   *  repeat rebuilds and the settle handler reuse the key instead of
   *  re-hashing the subset graph every time. */
  let viewKeyCache: {
    paths: string[];
    edges: Uint32Array;
    signature: string;
    key: string;
  } | null = null;
  const cachedLayoutKey = (
    subsetPaths: string[],
    subsetEdges: Uint32Array,
    signature: LayoutSignature,
  ): string => {
    const paths = ctx.pathsRef.current;
    const edges = ctx.edgesRef.current;
    const sig = JSON.stringify(signature);
    if (
      viewKeyCache &&
      viewKeyCache.paths === paths &&
      viewKeyCache.edges === edges &&
      viewKeyCache.signature === sig
    ) {
      return viewKeyCache.key;
    }
    const key = layoutKey(subsetPaths, subsetEdges, signature);
    viewKeyCache = { paths, edges, signature: sig, key };
    return key;
  };
  const forcesFor = (c: GraphEngineControls): LayoutForces => ({
    repulsion: repelForce(c.repelStrength ?? 10),
    springLength: Math.max(10, c.linkDistance ?? 250),
    springStrength: linkStrength(c.linkStrength ?? 1),
    gravity: centerGravity(c.centerStrength ?? 0.52),
  });
  const viewSignature = (c: GraphEngineControls, forces: LayoutForces): LayoutSignature => ({
    query: c.query,
    scope: {
      local: !!c.local,
      // The active note is only a layout input in local mode.
      root: c.local ? (c.localRoot ?? c.activeNotePath ?? null) : null,
      depth: c.localDepth,
      forelinks: c.localForelinks ?? true,
      backlinks: c.localBacklinks ?? true,
      interlinks: c.localInterlinks ?? true,
    },
    filters: {
      orphans: !!c.showOrphans,
      tags: !!c.showTags,
      folders: !!c.showFolders,
      attachments: !!c.showAttach,
      hideUnresolved: c.hideUnresolved ?? true,
    },
    forces,
  });
  const topologyNow = (): string => {
    const paths = ctx.pathsRef.current;
    const edges = ctx.edgesRef.current;
    if (topologyCache && topologyCache.paths === paths && topologyCache.edges === edges) {
      return topologyCache.key;
    }
    const key = topologyKey(paths, edges);
    topologyCache = { paths, edges, key };
    return key;
  };
  /** `new Set(paths)` is not free at 25k and the snapshot only changes on load. */
  let allowedCache: { paths: string[]; set: Set<string> } | null = null;
  const allowedPathsFor = (paths: string[]): ReadonlySet<string> => {
    if (!allowedCache || allowedCache.paths !== paths) {
      allowedCache = { paths, set: new Set(paths) };
    }
    return allowedCache.set;
  };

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
    ctx.activeEdgesRef.current = subset.edges;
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
    // Auto-fit is triggered by draw.ts when real positions arrive, or preserved
    // if a valid camera transform was restored by persistedState.
    // Rebuild renderer color + reset hover flags for the new subset.
    const renderer = ctx.rendererRef.current;
    if (!renderer) return;
    renderer.setSizes(subset.sizes);
    renderer.setNodeSizeMult(c.nodeSizeMult ?? 1);
    renderer.setLineSizeMult(c.lineSizeMult ?? 1);
    const colorContext = buildColorContext(ctx);
    renderer.setColors(buildColorArray(map, colorContext));
    const baseAlphas = buildAlphaArray(map, colorContext);
    ctx.nodeAlphaBaseRef.current = baseAlphas;
    renderer.setNodeAlphas(baseAlphas);
    renderer.setEdges(subset.edges, subset.edges.length / 2);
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
    if (ctx.timelapseRevealRef.current) applyTimelapseReveal(ctx);
    if (ctx.flagsRef.current.length !== map.length) {
      ctx.flagsRef.current = new Float32Array(map.length);
    } else {
      ctx.flagsRef.current.fill(0);
    }
    ctx.flagsDirtyRef.current = true;
    renderer.setHasHover(false);

    if (!ctx.syntheticRef.current) {
      const forces = forcesFor(c);
      // A settled layout is only trusted under the same full-graph topology
      // (node set, undirected edge set). The store is pruned to this vault's
      // paths on load, so foreign or deleted notes can never seed it. Force
      // params stay out of the topology: a force edit reuses the positions
      // and the view key forces one more cool. Hashing the whole graph is
      // skipped unless the snapshot changed.
      const topology = topologyNow();
      const viewKey = cachedLayoutKey(
        map.map((full) => paths[full] ?? ""),
        subset.edges,
        viewSignature(c, forces),
      );
      viewKeyForSave = viewKey;
      const allowedPaths = allowedPathsFor(paths);
      const stored = loadLayout(ctx.vaultPathRef.current, allowedPaths);
      const seeded = buildLayoutSeed(map, paths, ctx.adjRef.current, stored);
      const trust = trustStoredLayout(stored, topology, viewKey, seeded);
      // A matching cache is a warm start, not a reason to skip the visible
      // settle: the graph animates from the seeded positions like Obsidian.
      // The settle still writes the refreshed layout back.
      storeUpToDate = false;
      if (ctx.simRef.current) {
        ctx.simRef.current.updateParams(forces);
        ctx.simRef.current.build(
          map.length,
          subset.edges,
          trust.seed && seeded ? seeded.positions : null,
          false,
        );
        ctx.rendererRef.current?.setSimSource(ctx.simRef.current);
        const freshPositions = ctx.simRef.current.readPositions();
        ctx.frameRef.current = {
          positions: freshPositions,
          nodeCount: map.length,
          alpha: ctx.simRef.current.alphaValue,
        };
        ctx.rendererRef.current?.setPositions(freshPositions);
      } else {
        const worker = ctx.workerRef.current;
        worker?.postMessage({
          action: "build",
          nodeCount: map.length,
          edges: subset.edges,
          seed: trust.seed && seeded ? seeded.positions : undefined,
          settled: false,
        });
        worker?.postMessage({
          action: "setParams",
          repelStrength: c.repelStrength ?? 10,
          linkDistance: c.linkDistance ?? 250,
          linkStrength: c.linkStrength ?? 1,
          centerStrength: c.centerStrength ?? 0.52,
          settled: false,
        });
      }
    } else if (map.length === 0) {
      renderer.setPositions(new Float32Array(0));
    }
    ctx.dirtyRef.current = true;
  };
  ctx.rebuildRef.current = rebuild;

  // The draw loop reports the one settle transition; keeping persistence here
  // means the hot loop never touches storage or cache keys.
  // A force slider reheats the sim without a rebuild, so the build-time keys
  // no longer describe the settled layout. Mark the store stale: the settle
  // handler below recomputes the keys from the live controls.
  ctx.markLayoutDirtyRef.current = () => {
    storeUpToDate = false;
  };

  ctx.onSettledRef.current = (positions) => {
    if (!viewKeyForSave || storeUpToDate) return;
    const c = ctx.controls.current;
    const map = ctx.activeMapRef.current;
    const paths = ctx.pathsRef.current;
    const entries = new Map<string, [number, number]>();
    for (let slot = 0; slot < map.length; slot++) {
      const path = paths[map[slot]];
      if (path === undefined) continue;
      entries.set(path, [positions[slot * 2], positions[slot * 2 + 1]]);
    }
    // Stamp the positions with the controls and topology that produced them,
    // not the ones captured at build time (a force edit reheats in place).
    const key = cachedLayoutKey(
      map.map((full) => paths[full] ?? ""),
      ctx.activeEdgesRef.current,
      viewSignature(c, forcesFor(c)),
    );
    const topology = topologyNow();
    // Encoding this entry (up to 480 KB) inside the settle frame drops a frame
    // exactly when the user is watching the graph come to rest. One task later
    // is still before anything can read it.
    const vault = ctx.vaultPathRef.current;
    const allowedPaths = allowedPathsFor(paths);
    window.setTimeout(
      () => saveLayout({ key, topology, vault, entries, allowedPaths }),
      0,
    );
    storeUpToDate = true;
  };
}
