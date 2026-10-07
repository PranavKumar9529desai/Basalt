// Loader: creates the worker, fetches the initial graph snapshot over binary
// IPC, and subscribes to vault changes. The worker stays a dynamic
// `new Worker(new URL(...))` import so main-thread code never statically
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  decodeBinaryGraphSnapshot,
  snapshotToGraphData,
} from "../../lib/graphData";
import { emitGraphError, emitGraphFrame } from "../../lib/benchState";
import type { EngineContext } from "./context";
export interface Loader {
  destroy: () => void;
}

/**
 * Create the worker, fetch the initial snapshot, and subscribe to vault
 * changes. The worker stays a dynamic `new Worker(new URL(...))` import so
 * main-thread code never statically bundles it.
 */
export function initLoader(ctx: EngineContext): Loader {
  const worker = ctx.simRef.current
    ? null
    : new Worker(new URL("../../lib/graphWorker.ts", import.meta.url), {
        type: "module",
      });
  ctx.workerRef.current = worker;
  if (worker) worker.onmessage = (e: MessageEvent) => {
    const data = e.data;
    if ("action" in data) {
      // The only union member with `action` is the error message.
      ctx.setError(data.message);
      emitGraphError(data.message);
      return;
    }
    const prev = ctx.frameRef.current;
    // A newer sim frame supersedes the previous one — return its transferred
    // position buffer to the worker's recycled pool so ticks stop allocating
    // a fresh ArrayBuffer per frame (the pool exists but nothing fed it).
    if (prev && prev.positions && prev.positions.buffer.byteLength > 0) {
      worker?.postMessage({ action: "recycle", buffer: prev.positions.buffer }, [
        prev.positions.buffer,
      ]);
    }
    ctx.frameRef.current = data;
    emitGraphFrame(data);
    ctx.dirtyRef.current = true;
    if (!prev) {
      console.log(
        `[graph:frame] first sim frame: nodes=${data.nodeCount} alpha=${typeof data.alpha === "number" ? data.alpha.toFixed(3) : "?"} pos0=${data.positions.length > 1 ? `${data.positions[0].toFixed(2)},${data.positions[1].toFixed(2)}` : "empty"}`,
      );
    }
  };

  const loadSnapshot = async () => {
    try {
      const buf = await invoke<ArrayBuffer>("get_graph");
      if (!buf || buf.byteLength < 24) {
        throw new Error("No graph data returned from vault");
      }
      const g = decodeBinaryGraphSnapshot(buf);
      if (g.node_count === 0) {
        throw new Error("No notes are available to graph");
      }
      const d = snapshotToGraphData(g);
      ctx.pathsRef.current = d.paths;
      ctx.tagsRef.current = d.tags;
      ctx.attachRef.current = d.attach;
      ctx.isTagRef.current = d.isTag;
      ctx.isFolderRef.current = d.isFolder;
      ctx.leafKindsRef.current = d.leafKinds;
      ctx.edgesRef.current = d.edges;
      ctx.edgeWeightsRef.current = d.edgeWeights;
      ctx.clusterRef.current = d.cluster;
      ctx.clusterCountRef.current = d.clusterCount;
      ctx.adjRef.current = d.adj;
      ctx.scaleInputsRef.current = d.scaleInputs;
      ctx.syntheticRef.current = false;
      console.log(
        `[graph] real vault graph: ${g.node_count} nodes, ${g.edges.length / 2} edges`,
      );
      ctx.setError(null);
    } catch (err) {
      console.error("[graph] get_graph failed:", err);
      ctx.syntheticRef.current = false;
      ctx.pathsRef.current = [];
      ctx.tagsRef.current = [];
      ctx.attachRef.current = [];
      ctx.isTagRef.current = [];
      ctx.isFolderRef.current = [];
      ctx.leafKindsRef.current = [];
      ctx.edgeWeightsRef.current = new Float32Array(0);
      ctx.adjRef.current = [];
      ctx.scaleInputsRef.current = new Float32Array(0);
      ctx.isTagRef.current = [];
      ctx.activeMapRef.current = [];
      ctx.activeEdgesRef.current = new Uint32Array(0);
      ctx.activeEdgeWeightsRef.current = new Float32Array(0);
      ctx.activeAdjRef.current = [];
      ctx.setError(err instanceof Error ? err.message : String(err));
      emitGraphError(err instanceof Error ? err.message : String(err));
    }
    ctx.setLoaded(true);
  };

  const reload = async () => {
    await loadSnapshot();
    ctx.rebuildRef.current();
  };

  let refreshTimer = 0;
  void loadSnapshot();
  const unlisten = listen("vault://file-changed", () => {
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(() => {
      ctx.setLoaded(false);
      void reload();
    }, 150);
  });

  return {
    destroy: () => {
      worker?.terminate();
      window.clearTimeout(refreshTimer);
      void unlisten.then((dispose) => dispose());
      ctx.simRef.current?.dispose();
      ctx.simRef.current = null;
    },
  };
}
