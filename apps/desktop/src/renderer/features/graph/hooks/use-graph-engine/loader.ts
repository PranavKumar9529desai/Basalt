import { CancellationTokenSource, RunOnceScheduler } from "@workspace/utils";
// Loader: chooses the stable engine, fetches the initial graph snapshot over
// binary IPC, and subscribes to vault changes. The worker stays a dynamic
// `new Worker(new URL(...))` import so main-thread code never statically
import { bulk } from "@workspace/platform";
import {
  decodeBinaryGraphSnapshot,
  snapshotToGraphData,
} from "../../lib/graphData";
import { emitGraphError, emitGraphFrame } from "../../lib/benchState";
import type { EngineContext } from "./context";
import { stopTimelapse } from "./timelapse";
export interface Loader {
  destroy: () => void;
}

/** Above this full-graph size the parallel GPU link step diverges; use the CPU reference. */
const GPU_NODE_LIMIT = 10_000;

/**
 * Fetch the initial snapshot, choose the stable engine for its size, and
 * subscribe to vault changes. The worker stays a dynamic
 * `new Worker(new URL(...))` import so main-thread code never statically
 * bundles it.
 */
export function initLoader(ctx: EngineContext): Loader {
  const cts = new CancellationTokenSource();

  const startWorker = (): Worker => {
    const worker = new Worker(new URL("../../lib/graphWorker.ts", import.meta.url), {
      type: "module",
    });
    ctx.workerRef.current = worker;
    worker.onerror = (err) => {
      console.error("[graphWorker error]", err);
      ctx.setError(err.message || "Graph worker error");
      emitGraphError(err.message || "Graph worker error");
    };
    worker.onmessage = (e: MessageEvent) => {
      const data = e.data;
      if ("action" in data) {
        ctx.setError(data.message);
        emitGraphError(data.message);
        return;
      }
      const prev = ctx.frameRef.current;
      // A newer sim frame supersedes the previous one — return its transferred
      // position buffer to the worker's recycled pool so ticks stop allocating
      // a fresh ArrayBuffer per frame (the pool exists but nothing fed it).
      if (prev && prev.positions && prev.positions.buffer.byteLength > 0) {
        worker.postMessage({ action: "recycle", buffer: prev.positions.buffer }, [
          prev.positions.buffer,
        ]);
      }
      ctx.frameRef.current = data;
      emitGraphFrame(data);
      ctx.dirtyRef.current = true;
      if (data.alpha <= 0.002) {
        ctx.onSettledRef.current?.(data.positions);
      }
    };
    return worker;
  };
  const loadSnapshot = async () => {
    stopTimelapse(ctx);
    const outcome = await bulk.get_graph();
    if (!outcome.ok) {
      if (cts.token.isCancellationRequested) return;
      const message = `${outcome.error.code}: ${outcome.error.message}`;
      console.error("[graph] get_graph failed:", outcome.error);
      ctx.setError(message);
      emitGraphError(message);
      ctx.setLoaded(true);
      return;
    }
    try {
      const buf = outcome.value;
      if (cts.token.isCancellationRequested) return;
      if (!buf || buf.byteLength < 24) {
        throw new Error("No graph data returned from vault");
      }
      const g = decodeBinaryGraphSnapshot(buf);
      if (cts.token.isCancellationRequested) return;
      if (g.node_count === 0) {
        throw new Error("No notes are available to graph");
      }
      if (g.node_count > GPU_NODE_LIMIT && ctx.simRef.current) {
        ctx.simRef.current.dispose();
        ctx.simRef.current = null;
        ctx.rendererRef.current?.setSimSource(null);
        console.log(
          `[Basalt Graph] ${g.node_count} nodes > ${GPU_NODE_LIMIT}: using the CPU reference (parallel GPU links diverge at this scale)`,
        );
      }
      if (!ctx.simRef.current && !ctx.workerRef.current) startWorker();
      const d = snapshotToGraphData(g);
      if (cts.token.isCancellationRequested) return;
      ctx.pathsRef.current = d.paths;
      ctx.tagsRef.current = d.tags;
      ctx.attachRef.current = d.attach;
      ctx.isTagRef.current = d.isTag;
      ctx.isFolderRef.current = d.isFolder;
      ctx.isUnresolvedRef.current = d.isUnresolved;
      ctx.leafKindsRef.current = d.leafKinds;
      ctx.edgesRef.current = d.edges;
      ctx.edgeWeightsRef.current = d.edgeWeights;
      ctx.clusterRef.current = d.cluster;
      ctx.clusterCountRef.current = d.clusterCount;
      ctx.adjRef.current = d.adj;
      ctx.forwardAdjRef.current = d.forwardAdj ?? [];
      ctx.backwardAdjRef.current = d.backwardAdj ?? [];
      ctx.scaleInputsRef.current = d.scaleInputs;
      ctx.revealRef.current = d.reveal;
      ctx.setError(null);
      ctx.setLoaded(true);
      ctx.rebuildRef.current();
    } catch (err) {
      if (cts.token.isCancellationRequested) return;
      console.error("[graph] get_graph failed:", err);
      ctx.syntheticRef.current = false;
      ctx.pathsRef.current = [];
      ctx.tagsRef.current = [];
      ctx.attachRef.current = [];
      ctx.isTagRef.current = [];
      ctx.isFolderRef.current = [];
      ctx.isUnresolvedRef.current = [];
      ctx.leafKindsRef.current = [];
      ctx.edgesRef.current = new Uint32Array(0);
      ctx.edgeWeightsRef.current = new Float32Array(0);
      ctx.adjRef.current = [];
      ctx.forwardAdjRef.current = [];
      ctx.backwardAdjRef.current = [];
      ctx.scaleInputsRef.current = new Float32Array(0);
      ctx.revealRef.current = new Float64Array(0);
      ctx.isTagRef.current = [];
      ctx.activeMapRef.current = [];
      ctx.activeEdgesRef.current = new Uint32Array(0);
      ctx.activeAdjRef.current = [];
      ctx.setError(err instanceof Error ? err.message : String(err));
      emitGraphError(err instanceof Error ? err.message : String(err));
      ctx.setLoaded(true);
    }
  };

  const reload = async () => {
    await loadSnapshot();
  };

  const refreshScheduler = new RunOnceScheduler(() => {
    ctx.setLoaded(false);
    void reload();
  }, 150);

  void loadSnapshot();
  const unlisten = ctx.onFileChanged?.(() => {
    refreshScheduler.schedule();
  });

  return {
    destroy: () => {
      cts.cancel();
      refreshScheduler.dispose();
      ctx.workerRef.current?.terminate();
      ctx.workerRef.current = null;
      unlisten?.();
      ctx.simRef.current?.dispose();
      ctx.simRef.current = null;
    },
  };
}
